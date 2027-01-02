import { describe, expect, it, vi } from "vitest";
import { manifestOf, type PublishedSite } from "./manifest.js";
import type { BuildOutput, PublishEvent } from "./publisher.js";
import {
  MANIFEST_FILE,
  publishToFolder,
  type RemoteFolder,
  uploadPathFor,
} from "./remote-folder.js";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array | undefined) => new TextDecoder().decode(data);
const build = (files: Record<string, string>): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])),
});

/** What the folder in memory refuses a read or a write with. */
const DENIED = new Error("Permission denied");

/** A folder in memory that records each write and removal, in order. */
function memoryFolder(files: Record<string, string> = {}) {
  const stored = new Map<string, Uint8Array>(
    Object.entries(files).map(([path, content]) => [path, bytes(content)]),
  );
  const log: string[] = [];
  const folder: RemoteFolder = {
    read: async (path) => stored.get(path),
    isThere: async (path) => (stored.has(path) ? "yes" : "no"),
    send: async (path, data) => {
      stored.set(path, data);
      return { sent: true };
    },
    rename: async (from, to) => {
      log.push(`write ${to}`);
      stored.set(to, stored.get(from) ?? new Uint8Array());
      return stored.delete(from);
    },
    write: async (path, data) => {
      log.push(`write ${path}`);
      stored.set(path, data);
    },
    remove: async (path) => {
      log.push(`remove ${path}`);
      return stored.delete(path) ? "removed" : "gone";
    },
    isRefusal: (error) => error === DENIED,
  };
  const manifest = () => JSON.parse(text(stored.get(MANIFEST_FILE))) as { files: object };
  return { folder, stored, log, manifest };
}

/** The site publishing in these tests, and the time it publishes at. */
const rosas: PublishedSite = { projectId: "rosas-bakery", destinationId: "live" };
const AT = new Date("2026-10-31T10:00:00.000Z");
const publishing = (site = rosas, replaceOtherSite = false) => ({
  site,
  url: "https://example.com/",
  now: () => AT,
  ...(replaceOtherSite ? { replaceOtherSite } : {}),
});

async function run(
  folder: RemoteFolder,
  files: Record<string, string>,
  signal = new AbortController().signal,
  as = publishing(),
) {
  const events: PublishEvent[] = [];
  for await (const event of publishToFolder(folder, build(files), signal, as)) {
    events.push(event);
  }
  return events;
}

const site = {
  "index.html": "home",
  "about.html": "about",
  "assets/css/site.css": "css",
  "assets/images/shop.webp": "image",
};

describe("publishToFolder", () => {
  it("uploads every file on a first publish, assets first and the home page last", async () => {
    const { folder, log, manifest } = memoryFolder();

    const events = await run(folder, site);

    expect(log).toEqual([
      // Lists the new files before they go (see the cancel tests).
      `write ${MANIFEST_FILE}`,
      "write assets/css/site.css",
      "write assets/images/shop.webp",
      "write about.html",
      "write index.html",
      `write ${MANIFEST_FILE}`,
    ]);
    expect(manifest()).toEqual({
      rulesSettled: true,
      ...manifestOf(build(site).files, rosas, AT.toISOString()),
    });
    expect(events.at(-1)).toEqual({
      type: "published",
      url: "https://example.com/",
      uploaded: 4,
      unchanged: 0,
      removed: 0,
    });
  });

  it("uploads only what changed, and removes only what it published, pages first", async () => {
    const host = memoryFolder({ "someone-else.txt": "theirs" });
    await run(host.folder, site);
    host.log.length = 0;

    const { "about.html": _gone, "assets/images/shop.webp": _image, ...kept } = site;
    const events = await run(host.folder, { ...kept, "index.html": "home, changed" });

    expect(host.log).toEqual([
      // Says the home page isn't known to be there as listed, before it goes (#3177).
      `write ${MANIFEST_FILE}`,
      "write index.html",
      `write ${MANIFEST_FILE}`,
      "remove about.html",
      "remove assets/images/shop.webp",
      `write ${MANIFEST_FILE}`,
    ]);
    // A file Webforge didn't put there stays.
    expect(text(host.stored.get("someone-else.txt"))).toBe("theirs");
    expect(events.at(-1)).toMatchObject({ uploaded: 1, unchanged: 1, removed: 2 });
    expect(Object.keys(host.manifest().files)).toEqual(["index.html", "assets/css/site.css"]);
  });

  it("tells that it's moving after each file removed (#2850)", async () => {
    const host = memoryFolder();
    await run(host.folder, site);
    host.log.length = 0;
    const movedOn = vi.fn(() => host.log.push("moved on"));

    const output = build({ "index.html": "home" });
    const { signal } = new AbortController();
    for await (const _ of publishToFolder(host.folder, output, signal, publishing(), movedOn)) {
      // Each event, until it's published.
    }

    expect(host.log.filter((entry) => !entry.includes(MANIFEST_FILE))).toEqual([
      "remove about.html",
      "moved on",
      "remove assets/images/shop.webp",
      "moved on",
      "remove assets/css/site.css",
      "moved on",
    ]);
  });

  it("says the site is about to change just before the first change, whichever it is (#3233)", async () => {
    const rules = "Redirect 301 /old.html /about.html";
    const host = memoryFolder();
    /** What the host had been asked to do as each `changing` came, and by the end. */
    const changes = async (files: Record<string, string>, htaccess?: string) => {
      host.log.length = 0;
      const at: string[][] = [];
      const wanted = {
        ...publishing(),
        ...(htaccess === undefined ? {} : { redirectRules: true }),
      };
      const output = { ...build(files), ...(htaccess === undefined ? {} : { htaccess }) };
      const signal = new AbortController().signal;
      for await (const event of publishToFolder(host.folder, output, signal, wanted)) {
        if (event.type === "changing") at.push([...host.log]);
      }
      return { at, next: host.log[at[0]?.length ?? 0] };
    };
    const manifest = `write ${MANIFEST_FILE}`;
    const { "about.html": _gone, ...fewer } = site;

    // A file sent, nothing at all, its .htaccess alone, then a file removed alone.
    expect(await changes(site)).toEqual({ at: [[manifest]], next: "write assets/css/site.css" });
    expect((await changes(site)).at).toEqual([]);
    expect(await changes(site, rules)).toEqual({ at: [[manifest]], next: "write .htaccess" });
    expect(await changes(fewer, rules)).toEqual({ at: [[manifest]], next: "remove about.html" });
  });

  it("reports each upload, then that it is published", async () => {
    const events = await run(memoryFolder().folder, { "index.html": "home", "a.css": "css" });

    expect(events).toEqual([
      { type: "preparing" },
      { type: "uploading", path: "a.css", done: 0, total: 2 },
      { type: "changing" },
      { type: "uploading", path: "index.html", done: 1, total: 2 },
      expect.objectContaining({ type: "published", uploaded: 2 }),
    ]);
  });

  it("treats a damaged or foreign manifest as a first publish, removing nothing", async () => {
    for (const damaged of [
      "not json",
      '{"version":2,"files":{}}',
      '{"version":1,"files":{"../x":"0"}}',
    ]) {
      const host = memoryFolder({ [MANIFEST_FILE]: damaged, "old.html": "old" });

      const events = await run(host.folder, { "index.html": "home" });

      expect(events.at(-1)).toMatchObject({ uploaded: 1, removed: 0 });
      expect(host.stored.has("old.html")).toBe(true);
    }
  });

  it("stops before the next file when cancelled, the manifest unsure of what was to go", async () => {
    const host = memoryFolder();
    await run(host.folder, { ...site, "same.html": "same" });
    const listed = host.manifest().files as Record<string, string>;
    const controller = new AbortController();
    const changed = Object.fromEntries(
      Object.entries(site).map(([path, content]) => [path, `${content} v2`]),
    );
    Object.assign(changed, { "same.html": "same" });

    const cancelled = publishToFolder(host.folder, build(changed), controller.signal, publishing());
    await cancelled.next(); // preparing
    await cancelled.next(); // the first upload's event
    controller.abort();

    await expect(cancelled.next()).rejects.toMatchObject({ code: "cancelled" });
    const unsure = Object.fromEntries(Object.keys(site).map((path) => [path, "0".repeat(40)]));
    expect(host.manifest().files).toEqual({ ...listed, ...unsure });
    // The live home page is still the published one.
    expect(text(host.stored.get("index.html"))).toBe("home");
  });

  it("removes a new page a cancel left on the host once the site drops it", async () => {
    const host = memoryFolder();
    await run(host.folder, { "index.html": "home" });
    const controller = new AbortController();
    const write = host.folder.write;
    host.folder.write = async (path, data) => {
      await write(path, data);
      // Cancelled once the new page has landed, before the home page goes.
      if (path === "offers.html") controller.abort();
    };

    const publishing = run(
      host.folder,
      { "index.html": "home, v2", "offers.html": "offers" },
      controller.signal,
    );
    await expect(publishing).rejects.toMatchObject({ code: "cancelled" });
    host.folder.write = write;
    expect(text(host.stored.get("offers.html"))).toBe("offers");

    // The person deletes the page, then publishes again.
    const events = await run(host.folder, { "index.html": "home, v2" });

    expect(host.stored.has("offers.html")).toBe(false);
    expect(events.at(-1)).toMatchObject({ uploaded: 1, removed: 1 });
  });

  it("sends again a new file a cancel may have cut off", async () => {
    const host = memoryFolder();
    await run(host.folder, { "index.html": "home" });
    const controller = new AbortController();
    controller.abort();

    await expect(
      run(host.folder, { "index.html": "home", "offers.html": "offers" }, controller.signal),
    ).rejects.toMatchObject({ code: "cancelled" });
    const events = await run(host.folder, { "index.html": "home", "offers.html": "offers" });

    expect(events.at(-1)).toMatchObject({ uploaded: 1, unchanged: 1 });
    expect(text(host.stored.get("offers.html"))).toBe("offers");
  });

  it("still removes next time the files a dropped connection left behind", async () => {
    const host = memoryFolder();
    await run(host.folder, site);
    const remove = host.folder.remove;
    host.folder.remove = async (path) => {
      await remove(path);
      throw new Error("The connection dropped");
    };

    await expect(run(host.folder, { "index.html": "home" })).rejects.toThrow("dropped");
    host.folder.remove = remove;
    const listed = Object.keys(host.manifest().files);
    expect(listed).toContain("assets/css/site.css");

    const events = await run(host.folder, { "index.html": "home" });
    // The pending manifest still lists the page removed before the drop; removing it again is a
    // no-op.
    expect(events.at(-1)).toMatchObject({ uploaded: 0, removed: 3 });
    expect([...host.stored.keys()].sort()).toEqual([MANIFEST_FILE, "index.html"]);
  });
});

describe("publishToFolder: the host's .htaccess (5.15, CC-7)", () => {
  const RULES = "<IfModule mod_rewrite.c>\nRewriteEngine On\n</IfModule>";
  const withRules = { ...publishing(), redirectRules: true };
  const OWN = "ErrorDocument 404 /404.html\n";

  /** Publishes `site` with `htaccess` as the build's rules. */
  async function publishRules(
    folder: RemoteFolder,
    htaccess: string | undefined,
    as: Parameters<typeof publishToFolder>[3],
  ) {
    const output: BuildOutput = { ...build(site), ...(htaccess === undefined ? {} : { htaccess }) };
    let last: PublishEvent | undefined;
    for await (const event of publishToFolder(folder, output, new AbortController().signal, as)) {
      last = event;
    }
    return last;
  }

  it("writes the rules into the host's file once the pages are there, keeping its own", async () => {
    const { folder, stored, log } = memoryFolder({ ".htaccess": OWN });
    await publishRules(folder, RULES, withRules);

    const written = text(stored.get(".htaccess"));
    expect(written).toContain("# BEGIN Webforge redirects\n");
    expect(written).toContain(`${RULES}\n# END Webforge redirects\n\n${OWN}`);
    // After the last page, before the manifest says the publish is done.
    expect(log.slice(-2)).toEqual(["write .htaccess", `write ${MANIFEST_FILE}`]);
    // Not one of the site's files: never in the manifest, never removed as one.
    expect(text(stored.get(MANIFEST_FILE))).not.toContain(".htaccess");
  });

  it("takes the block out when the site has no old addresses now, or the option is off", async () => {
    const { folder, stored } = memoryFolder({ ".htaccess": OWN });
    await publishRules(folder, RULES, withRules);
    await publishRules(folder, undefined, withRules);
    expect(text(stored.get(".htaccess"))).toBe(OWN);

    await publishRules(folder, RULES, withRules);
    await publishRules(folder, RULES, publishing());
    expect(text(stored.get(".htaccess"))).toBe(OWN);
  });

  it("removes a file that held only its block, and writes nothing that hasn't changed", async () => {
    const { folder, stored, log } = memoryFolder();
    await publishRules(folder, RULES, withRules);
    log.length = 0;
    const same = await publishRules(folder, RULES, withRules);
    expect(log.filter((entry) => entry.endsWith(".htaccess"))).toEqual([]);
    expect(same).toHaveProperty("nothingChanged", true);

    // Only the rules go, which visitors can notice (#3197).
    const tidied = await publishRules(folder, undefined, publishing());
    expect(tidied).not.toHaveProperty("nothingChanged");
    expect(stored.has(".htaccess")).toBe(false);
    expect(log).toContain("remove .htaccess");
  });

  it("publishes without the option even when the host refuses its .htaccess, not with it", async () => {
    const { folder } = memoryFolder();
    const refusing: RemoteFolder = {
      ...folder,
      read: async (path) => (path === ".htaccess" ? undefined : folder.read(path)),
      isThere: async () => "unsure",
    };
    await expect(publishRules(refusing, RULES, publishing())).resolves.toMatchObject({
      type: "published",
    });
    await expect(publishRules(refusing, RULES, withRules)).rejects.toMatchObject({
      code: "rules-refused",
    });
    // With nothing to write in it, there's nothing it could lose (#3249).
    await expect(publishRules(refusing, undefined, withRules)).resolves.toMatchObject({
      type: "published",
    });

    // A lost connection says what it was, as no setting would put it right.
    const lost = new Error("The connection dropped");
    const dropped: RemoteFolder = {
      ...folder,
      read: async (path) => {
        if (path === ".htaccess") throw lost;
        return folder.read(path);
      },
    };
    await expect(publishRules(dropped, RULES, withRules)).rejects.toBe(lost);
  });

  it("never touches a host's file it can't read as text, or one it isn't asked to", async () => {
    const binary = new Uint8Array([0xff, 0xfe, 0x00]);
    const { folder, stored, log } = memoryFolder();
    stored.set(".htaccess", binary);
    await publishRules(folder, RULES, withRules);
    expect(stored.get(".htaccess")).toBe(binary);

    const plain = memoryFolder({ ".htaccess": OWN });
    await publishRules(plain.folder, RULES, publishing());
    expect(plain.log.filter((entry) => entry.endsWith(".htaccess"))).toEqual([]);
    expect(log.filter((entry) => entry.endsWith(".htaccess"))).toEqual([]);
  });
});

describe("uploadPathFor", () => {
  it("records the site that published and when, in manifest version 2 (A8)", async () => {
    const { folder, manifest } = memoryFolder();

    await run(folder, site);

    expect(manifest()).toMatchObject({
      version: 2,
      site: rosas,
      publishedAt: "2026-10-31T10:00:00.000Z",
    });
  });

  it("stops with other-site before anything is written to another project's folder (A8)", async () => {
    const host = memoryFolder();
    await run(host.folder, site);
    const before = new Map(host.stored);
    host.log.length = 0;
    const other = { projectId: "draft-copy", destinationId: "live" };

    await expect(
      run(host.folder, { "index.html": "draft" }, undefined, publishing(other)),
    ).rejects.toMatchObject({
      code: "other-site",
    });
    expect(host.log).toEqual([]);
    expect(host.stored).toEqual(before);

    // Once the person agrees to replace it (4.5), it publishes over it, removing what it dropped.
    const events = await run(
      host.folder,
      { "index.html": "draft" },
      undefined,
      publishing(other, true),
    );
    expect(events.at(-1)).toMatchObject({ type: "published", removed: 3 });
    expect(host.manifest()).toMatchObject({ site: other });
  });

  it("asks before publishing over a version 1 manifest, which names no site, then makes it this site's", async () => {
    const digests = manifestOf(build(site).files, rosas, AT.toISOString()).files;
    const host = memoryFolder({
      [MANIFEST_FILE]: JSON.stringify({ version: 1, files: digests }),
      ...site,
    });

    await expect(run(host.folder, site)).rejects.toMatchObject({ code: "other-site" });
    expect(host.log).toEqual([]);

    // Once the person agrees, it reads as this site's from then on: unchanged files stay.
    const replaced = await run(host.folder, site, undefined, publishing(rosas, true));
    expect(replaced.at(-1)).toMatchObject({ uploaded: 0, unchanged: 4 });
    expect(host.manifest()).toMatchObject({ version: 2, site: rosas });
    // Another destination of the same site is the same site.
    const staging = { ...rosas, destinationId: "staging" };
    expect((await run(host.folder, site, undefined, publishing(staging))).at(-1)).toMatchObject({
      type: "published",
    });
  });

  it("names a hidden file beside the one it replaces", () => {
    expect(uploadPathFor("index.html")).toBe(".index.html.webforge-upload");
    expect(uploadPathFor("assets/css/site.css")).toBe("assets/css/.site.css.webforge-upload");
  });
});
