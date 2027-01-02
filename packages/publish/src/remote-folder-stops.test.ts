import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OLD_RULES_COPY, RULES_COPY } from "./host-rules.js";
import type { BuildOutput, PublishEvent } from "./publisher.js";
import {
  MANIFEST_FILE,
  publishOver,
  publishToFolder,
  type RemoteFolder,
  uploadPathFor,
} from "./remote-folder.js";

// A publish to a host's folder that stops part-way (#3177): wherever it stops, and whatever is
// published next, every file is right afterwards; and what the person hears is what happened.

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (data: Uint8Array) => new TextDecoder().decode(data);

/** A version of the site: its files, and its rules for old addresses. */
type Version = { readonly files: Record<string, string>; readonly rules: string };

const EARLIER: Version = {
  files: {
    "index.html": "home, earlier",
    "about.html": "about, earlier",
    "gone.html": "gone",
    "assets/site.css": "css",
    "assets/old.webp": "old",
  },
  rules: "earlier rules",
};
const { "gone.html": _page, "assets/old.webp": _image, ...KEPT } = EARLIER.files;
const CHANGED = { "index.html": "home, next", "about.html": "about, next" };

const outputOf = ({ files, rules }: Version): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, text]) => [path, encode(text)])),
  htaccess: rules,
});
const destination = {
  site: { projectId: "rosas-bakery", destinationId: "live" },
  url: "https://example.com/",
  redirectRules: true,
};

/**
 * A host in memory that takes each step a server does, one at a time, and whose connection drops
 * before step `dropAt`. `twoStep`: its rename won't replace a file, so the old one goes first.
 */
function hostOf(twoStep = false) {
  const stored = new Map<string, string>();
  let taken = 0;
  let dropAt = Number.POSITIVE_INFINITY;
  const step = <T>(act: () => T): T => {
    if (taken >= dropAt) throw new Error("The connection dropped");
    taken += 1;
    return act();
  };
  const folder: RemoteFolder = {
    read: async (path) => {
      const text = stored.get(path);
      return text === undefined ? undefined : encode(text);
    },
    write: async (path, data) => {
      const text = decode(data);
      const upload = uploadPathFor(path);
      step(() => stored.set(upload, text.slice(0, text.length >> 1)));
      step(() => stored.set(upload, text));
      if (twoStep) step(() => stored.delete(path));
      step(() => {
        stored.set(path, text);
        stored.delete(upload);
      });
    },
    remove: async (path) => step(() => (stored.delete(path) ? "removed" : "gone")),
    isThere: async (path) => (stored.has(path) ? "yes" : "no"),
    send: async (path, data) => {
      const text = decode(data);
      step(() => stored.set(path, ""));
      step(() => stored.set(path, text.slice(0, text.length >> 1)));
      step(() => stored.set(path, text));
      return { sent: true };
    },
    rename: async (from, to) => {
      if (twoStep && stored.has(to)) return false;
      step(() => {
        stored.set(to, stored.get(from) ?? "");
        stored.delete(from);
      });
      return true;
    },
    isRefusal: () => false,
  };
  return {
    stored,
    folder,
    /** Drops the connection before the step `steps` from now; never, without it. */
    dropAfter(steps = Number.POSITIVE_INFINITY) {
      taken = 0;
      dropAt = steps;
    },
    /** What visitors can reach: not the manifest, nor what was being sent. */
    site: () =>
      Object.fromEntries(
        [...stored]
          .filter(([path]) => path !== MANIFEST_FILE && !path.endsWith(".webforge-upload"))
          .sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
  };
}

async function publish(folder: RemoteFolder, version: Version) {
  const events: PublishEvent[] = [];
  const { signal } = new AbortController();
  for await (const event of publishToFolder(folder, outputOf(version), signal, destination)) {
    events.push(event);
  }
  return events;
}

describe("a publish stopped at every step a server takes (#3177)", () => {
  const NEXT: Record<string, Version> = {
    "changes pages": { files: { ...EARLIER.files, ...CHANGED }, rules: "next rules" },
    "changes, adds and drops": {
      files: { ...KEPT, ...CHANGED, "assets/new.webp": "new", "new.html": "new" },
      rules: "next rules",
    },
    "only drops pages": { files: KEPT, rules: "next rules" },
  };
  const cases = Object.entries(NEXT).flatMap(([what, next]) => [
    { what, next, host: "one step", twoStep: false },
    { what, next, host: "two steps", twoStep: true },
  ]);

  it.each(cases)(
    "$what, replacing files in $host: either version is then right",
    async ({ next, twoStep }) => {
      /** The step the publish stops at, until it gets to its end: how many there are. */
      const wrong: string[] = [];
      const right = new Map<Version, string>();
      for (const version of [EARLIER, next]) {
        const host = hostOf(twoStep);
        await publish(host.folder, version);
        right.set(version, JSON.stringify(host.site()));
      }
      let stops = 0;
      for (let finished = false; !finished; stops += 1) {
        for (const [name, version] of Object.entries({ EARLIER, next })) {
          const host = hostOf(twoStep);
          await publish(host.folder, EARLIER);
          host.dropAfter(stops);
          finished = await publish(host.folder, next).then(
            () => true,
            () => false,
          );
          host.dropAfter();
          await publish(host.folder, version);

          if (JSON.stringify(host.site()) !== right.get(version)) {
            wrong.push(`${name}, after ${stops} steps`);
          }
        }
      }

      expect(wrong).toEqual([]);
      // It did stop, at each step of several files.
      expect(stops).toBeGreaterThan(10);
    },
  );
});

describe("a publish stopped as it changes the host's own .htaccess (#3249)", () => {
  const OWN = "AuthType Basic\n";
  const next: Version = { ...EARLIER, rules: "next rules" };
  /** A host whose rename won't replace a file, with EARLIER published over the owner's rules. */
  const withOwn = async () => {
    const host = hostOf(true);
    host.stored.set(".htaccess", OWN);
    await publish(host.folder, EARLIER);
    return host;
  };
  /** Publishes `version`, dropping the connection after `steps`: the event it ended with, if it did. */
  const stoppedAfter = async (
    host: ReturnType<typeof hostOf>,
    version: Version,
    steps?: number,
  ): Promise<PublishEvent | undefined> => {
    host.dropAfter(steps);
    try {
      return (await publish(host.folder, version)).at(-1);
    } catch {
      return undefined;
    } finally {
      host.dropAfter();
    }
  };
  const isCopy = (path: string) => path.endsWith(".webforge-upload");
  const isWhole = (text: string | undefined) => text?.endsWith(OWN) === true;

  it("puts it right wherever it stops, and wherever the next one does", async () => {
    const right = await withOwn();
    await publish(right.folder, next);
    const wrong: string[] = [];
    let first = 0;
    for (let finished = false; !finished; first += 1) {
      for (let second = 0, settled = false; !settled; second += 1) {
        const host = await withOwn();
        finished = (await stoppedAfter(host, next, first)) !== undefined;
        settled = (await stoppedAfter(host, next, second)) !== undefined;
        const { stored } = host;
        if (!isWhole(stored.get(".htaccess")) && !isWhole(stored.get(RULES_COPY))) {
          wrong.push(`lost after ${first}, then ${second}`);
        }
        await publish(host.folder, next);
        if (stored.get(".htaccess") !== right.stored.get(".htaccess")) {
          wrong.push(`not right after ${first}, then ${second}`);
        }
        if ([...stored.keys()].some(isCopy)) wrong.push(`a copy after ${first}, then ${second}`);
      }
    }

    expect(wrong).toEqual([]);
    expect(first).toBeGreaterThan(8);
  });

  it("says so once whenever it put the file back, and not otherwise", async () => {
    const wrong: string[] = [];
    let times = 0;
    for (let steps = 0, finished = false; !finished; steps += 1) {
      const host = await withOwn();
      finished = (await stoppedAfter(host, next, steps)) !== undefined;
      const broken = !isWhole(host.stored.get(".htaccess"));
      if (broken) times += 1;

      const told = await stoppedAfter(host, next);
      const again = await stoppedAfter(host, next);

      if ((told as { rulesPutBack?: true }).rulesPutBack !== (broken || undefined)) {
        wrong.push(`after ${steps} steps`);
      }
      if (again !== undefined && "rulesPutBack" in again) wrong.push(`twice, after ${steps} steps`);
    }

    expect(wrong).toEqual([]);
    // Removed, emptied as it's opened, and half of it sent.
    expect(times).toBeGreaterThan(1);
  });

  /** `.htaccess` part-written beside its copy, as a stop in the middle leaves them. */
  const halfWritten = async () => {
    const host = await withOwn();
    const whole = host.stored.get(".htaccess") ?? "";
    host.stored.set(RULES_COPY, whole);
    host.stored.set(".htaccess", whole.slice(0, 30));
    const { rulesSettled: _settled, ...list } = JSON.parse(host.stored.get(MANIFEST_FILE) ?? "");
    host.stored.set(MANIFEST_FILE, JSON.stringify(list));
    return host;
  };

  it("says so with the next that goes live, when the one that put it back stopped after", async () => {
    const host = await halfWritten();
    const remove = async () => {
      throw new Error("The connection dropped");
    };
    const files = KEPT;
    await expect(
      publish({ ...host.folder, remove }, { files, rules: EARLIER.rules }),
    ).rejects.toThrow();
    expect(isWhole(host.stored.get(".htaccess"))).toBe(true);
    // Stopped again, with files of its own sent.
    const changed = { ...EARLIER, files: { ...KEPT, ...CHANGED } };
    await expect(publish({ ...host.folder, remove }, changed)).rejects.toThrow();

    expect((await publish(host.folder, changed)).at(-1)).toHaveProperty("rulesPutBack", true);
    expect((await publish(host.folder, changed)).at(-1)).not.toHaveProperty("rulesPutBack");
  });

  it("is too late to cancel once there's a file put back to tell of", async () => {
    const host = await withOwn();
    const list = JSON.parse(host.stored.get(MANIFEST_FILE) ?? "");
    host.stored.set(MANIFEST_FILE, JSON.stringify({ ...list, rulesPutBack: true }));
    const controller = new AbortController();
    const folder: RemoteFolder = {
      ...host.folder,
      write: async (path, data) => {
        controller.abort();
        await host.folder.write(path, data);
      },
    };
    let last: PublishEvent | undefined;
    const run = publishToFolder(folder, outputOf(EARLIER), controller.signal, destination);
    for await (const event of run) last = event;

    expect(last).toMatchObject({ type: "published", rulesPutBack: true, nothingChanged: true });
  });

  it("looks for a copy only after a publish that stopped", async () => {
    const host = await withOwn();
    const read: string[] = [];
    const folder: RemoteFolder = {
      ...host.folder,
      read: async (path) => {
        read.push(path);
        return host.folder.read(path);
      },
    };
    await publish(folder, next);
    expect(read).toEqual([MANIFEST_FILE, ".htaccess"]);

    await stoppedAfter(host, { ...next, files: { ...EARLIER.files, ...CHANGED } }, 6);
    read.length = 0;
    await publish(folder, next);
    expect(read.filter(isCopy)).toEqual([RULES_COPY, OLD_RULES_COPY]);
  });
});

describe("the list left under its upload name (#3177)", () => {
  const upload = uploadPathFor(MANIFEST_FILE);

  /** A host with EARLIER published, whose list is only at its upload name, as `change` leaves it. */
  const withListLeft = async (change: (list: string) => string = (list) => list) => {
    const host = hostOf();
    await publish(host.folder, EARLIER);
    const list = host.stored.get(MANIFEST_FILE) ?? "";
    host.stored.delete(MANIFEST_FILE);
    host.stored.set(upload, change(list));
    return host;
  };

  it("says which files may be there, and is believed of none of them", async () => {
    const host = await withListLeft();
    // An old list: the page isn't what it says.
    host.stored.set("about.html", "about, from another time");

    const events = await publish(host.folder, { ...EARLIER, files: KEPT });

    expect(events.at(-1)).toMatchObject({ uploaded: 3, unchanged: 0, removed: 2 });
    expect(host.site()).toMatchObject(KEPT);
    expect(host.stored.has("gone.html")).toBe(false);
    expect(host.stored.has(upload)).toBe(false);
  });

  it("is asked about when it's another site's", async () => {
    const host = await withListLeft((list) => list.replace("rosas-bakery", "someone-else"));

    await expect(publish(host.folder, EARLIER)).rejects.toMatchObject({ code: "other-site" });
  });

  it("counts for nothing when only half of it was sent", async () => {
    const host = await withListLeft((list) => list.slice(0, list.length >> 1));

    const events = await publish(host.folder, { ...EARLIER, files: KEPT });

    expect(events.at(-1)).toMatchObject({ uploaded: 3, removed: 0 });
  });
});

describe("what stopping a publish over a connection means (#3177)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const next: Version = { files: { ...KEPT, ...CHANGED }, rules: "next rules" };
  const PASS = async () => undefined;

  /**
   * Publishes `version` over EARLIER on a connection that closing makes every request fail, calling
   * `before` ahead of each request (`write index.html`, `remove gone.html`) and `onEvent` at each
   * event: what it ended with, and the site then.
   */
  async function publishing({
    version = next,
    before = PASS,
    onEvent = () => undefined,
    controller = new AbortController(),
  }: {
    readonly version?: Version;
    readonly before?: (change: string, controller: AbortController) => Promise<void>;
    readonly onEvent?: (event: PublishEvent, controller: AbortController) => void;
    readonly controller?: AbortController;
  }) {
    const host = hostOf();
    await publish(host.folder, EARLIER);
    let fail = (_error: Error) => {};
    const closed = new Promise<never>((_resolve, reject) => {
      fail = reject;
    });
    closed.catch(() => undefined);
    const close = vi.fn(() => fail(new Error("The connection closed")));
    const request = async <T>(what: string, act: () => Promise<T>): Promise<T> => {
      await Promise.race([closed, before(what, controller)]);
      const answer = await Promise.race([closed, act()]);
      answered();
      return answer;
    };
    let answered = () => {};
    const connection = {
      open: async (movedOn: () => void): Promise<RemoteFolder> => {
        answered = movedOn;
        return opened;
      },
      close,
      errorCode: (error: unknown) =>
        error instanceof Error && error.message === "Refused" ? ("rejected" as const) : undefined,
    };
    const opened: RemoteFolder = {
      read: (path) => request(`read ${path}`, () => host.folder.read(path)),
      write: (path, data) => request(`write ${path}`, () => host.folder.write(path, data)),
      remove: (path) => request(`remove ${path}`, () => host.folder.remove(path)),
      isThere: (path) => request(`ask ${path}`, () => host.folder.isThere(path)),
      send: (path, data) => request(`send ${path}`, () => host.folder.send(path, data)),
      rename: (from, to) => request(`write ${to}`, () => host.folder.rename(from, to)),
      isRefusal: (error) => error instanceof Error && error.message === "Refused",
    };
    const movedOn = vi.fn();
    const run = publishOver(connection, outputOf(version), destination, controller.signal, movedOn);
    let last: PublishEvent | undefined;
    try {
      for await (const event of run) {
        last = event;
        onEvent(event, controller);
      }
      return { ended: last, site: host.site(), close };
    } catch (error) {
      return { error, site: host.site(), close };
    }
  }
  /** Cancels just ahead of `change`. */
  const cancelAt = (change: string) => async (at: string, controller: AbortController) => {
    if (at === change) controller.abort();
  };
  const SITE = async () => {
    const host = hostOf();
    await publish(host.folder, EARLIER);
    return host.site();
  };

  it("is cancelled, with nothing changed, until the first file starts", async () => {
    const before = await SITE();
    const already = new AbortController();
    already.abort();
    for (const stopped of [
      await publishing({ controller: already }),
      await publishing({ before: cancelAt(`write ${MANIFEST_FILE}`) }),
      await publishing({
        onEvent: (event, controller) => {
          if (event.type === "uploading") controller.abort();
        },
      }),
    ]) {
      expect(stopped.error).toMatchObject({ code: "cancelled", partWay: false });
      expect(stopped.site).toEqual(before);
      expect(stopped.close).toHaveBeenCalled();
    }
  });

  it("is cancelled part-way from then until the last has landed", async () => {
    for (const change of ["write about.html", "write index.html"]) {
      const { error } = await publishing({ before: cancelAt(change) });
      expect(error).toMatchObject({ code: "cancelled", partWay: true });
    }
  });

  it("is still cancelled by one that comes as the last file lands", async () => {
    const host = hostOf();
    await publish(host.folder, EARLIER);
    const controller = new AbortController();
    const folder: RemoteFolder = {
      ...host.folder,
      write: async (path, data) => {
        await host.folder.write(path, data);
        // The connection is closed by it, so nothing after this could be finished.
        if (path === "index.html") controller.abort();
      },
    };
    const howFar = { changing: false, landed: false };
    const run = publishToFolder(
      folder,
      outputOf(next),
      controller.signal,
      destination,
      undefined,
      howFar,
    );

    await expect(
      (async () => {
        for await (const _ of run) {
          // Each event, until it's cancelled.
        }
      })(),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(howFar).toEqual({ changing: true, landed: false });
  });

  it.each(["read .htaccess", "write .htaccess", "remove gone.html", "remove assets/old.webp"])(
    "finishes when it's cancelled after the last file, at %s",
    async (change) => {
      const whole = await publishing({});
      const { ended, site } = await publishing({ before: cancelAt(change) });

      expect(ended).toMatchObject({ type: "published", uploaded: 2, removed: 2 });
      expect(site).toEqual(whole.site);
    },
  );

  it("with nothing to send, is cancelled until the first change on the host", async () => {
    const drops: Version = { files: KEPT, rules: EARLIER.rules };
    const early = await publishing({
      version: drops,
      onEvent: (event, controller) => {
        if (event.type === "preparing") controller.abort();
      },
    });
    expect(early.error).toMatchObject({ code: "cancelled", partWay: false });
    expect(early.site).toEqual(await SITE());

    const late = await publishing({ version: drops, before: cancelAt("remove gone.html") });
    expect(late.ended).toMatchObject({ type: "published", uploaded: 0, removed: 2 });
  });

  it("with nothing to change, is never too late to cancel", async () => {
    const same = await publishing({
      version: EARLIER,
      before: cancelAt(`write ${MANIFEST_FILE}`),
    });
    expect(same.error).toMatchObject({ code: "cancelled", partWay: false });
    expect(same.site).toEqual(await SITE());

    // As its last request ends, too.
    const host = hostOf();
    await publish(host.folder, EARLIER);
    const controller = new AbortController();
    const folder: RemoteFolder = {
      ...host.folder,
      write: async (path, data) => {
        await host.folder.write(path, data);
        controller.abort();
      },
    };
    const run = publishToFolder(folder, outputOf(EARLIER), controller.signal, destination);
    await expect(
      (async () => {
        for await (const _ of run) {
          // Each event, until it's cancelled.
        }
      })(),
    ).rejects.toMatchObject({ code: "cancelled" });
  });

  it("says why the host failed after a cancel that came too late, not that it was cancelled", async () => {
    const { error } = await publishing({
      before: async (change, controller) => {
        if (change !== "write .htaccess") return;
        controller.abort();
        throw new Error("Refused");
      },
    });

    expect(error).toMatchObject({ code: "rules-refused", partWay: true });
  });

  it("says that a failure is part-way only once a file has started", async () => {
    const failing = (change: string) => ({
      before: async (at: string) => {
        if (at === change) throw new Error("Refused");
      },
    });

    const list = await publishing(failing(`write ${MANIFEST_FILE}`));
    expect(list.error).toMatchObject({ code: "rejected", partWay: false });
    const page = await publishing(failing("write about.html"));
    expect(page.error).toMatchObject({ code: "rejected", partWay: true });
  });

  it("gives up on a host that does nothing for 10 seconds after such a cancel", async () => {
    const stopped = publishing({
      before: (change, controller) => {
        if (change !== "remove gone.html") return Promise.resolve();
        controller.abort();
        return new Promise(() => undefined);
      },
    });
    let settled = false;
    void stopped.then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await stopped).error).toMatchObject({ code: "timeout", partWay: true });
  });

  it("waits longer than that for one that keeps going", async () => {
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const slow = publishing({
      before: async (change, controller) => {
        if (change === "write .htaccess") controller.abort();
        if (controller.signal.aborted) await wait(8_000);
      },
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect((await slow).ended).toMatchObject({ type: "published" });
  });
});
