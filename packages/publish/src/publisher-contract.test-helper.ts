import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { shortLimit } from "@webforge/test-utils/vitest";
import { describe, expect, it, onTestFinished } from "vitest";
import { RULES_COPY } from "./host-rules.js";
import type { BuildOutput, PublishEvent, Publisher } from "./publisher.js";
import { MANIFEST_FILE, uploadPathFor } from "./remote-folder.js";

// What every publisher to a host's folder promises (0.3, #991), run against each one with a real
// server of its kind (FTP, SFTP): it sends only what changed, leaves the host's other files alone,
// keeps the live site whole when cancelled, tells its failures apart, and never says the password.

/** A destination whose folder and port a test can change. */
type FolderDestination = { readonly folder: string; readonly port?: number };

/** A publisher under test, read once its server has started (`beforeAll`). */
export type PublisherUnderTest<D extends FolderDestination> = {
  /** The publisher signing in with `password`; its limits as its options have them. */
  readonly publisher: (
    password: string,
    limits?: { readonly quietMs?: number; readonly maxReadBytes?: number },
  ) => Publisher<D>;
  /** The test server's site folder, as a destination names it. */
  readonly destination: () => D;
  /** Where the test server keeps the site's files on disk. */
  readonly siteFolder: () => string;
  /** The password the test server takes. */
  readonly password: string;
  /**
   * The test server, for a test to drop its connections, have them answer nothing more, hold a
   * request by its name until what's given for it settles, refuse one by its name and path, or cut
   * short a file sent to a path.
   */
  readonly server: () => {
    drop(): void;
    silence(): void;
    hold(next?: (request: string) => Promise<unknown> | undefined): void;
    refuse(next?: (request: string, path: string) => boolean): void;
    cut(
      next?: (path: string) => { readonly after: number; readonly drop?: boolean } | undefined,
    ): void;
  };
};

const bytes = (text: string) => new TextEncoder().encode(text);

/** A site's files, as the export builds them. */
export const build = (files: Record<string, string>): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])),
});

/** Runs a publish to its end: its events, or the error it stopped with. */
export async function run(
  publishing: AsyncIterable<PublishEvent>,
): Promise<{ readonly events: PublishEvent[]; readonly error?: unknown }> {
  const events: PublishEvent[] = [];
  try {
    for await (const event of publishing) events.push(event);
  } catch (error) {
    return { events, error };
  }
  return { events };
}

const SITE = {
  "index.html": "<p>Home</p>",
  "about.html": "<p>About</p>",
  "assets/css/site.css": "body {}",
};

/**
 * The tests every folder publisher passes, against the server `under` names. Each talks to a real
 * server over the network stack, several publishes in some.
 */
export function describePublisherContract<D extends FolderDestination>(
  name: string,
  under: () => PublisherUnderTest<D>,
): void {
  describe(`${name}: what every folder publisher promises (0.3, #991)`, () => {
    const publish = async (files: Record<string, string>) => {
      const { publisher, destination, password } = under();
      const { events, error } = await run(
        publisher(password).publish(build(files), destination(), AbortSignal.timeout(30_000)),
      );
      if (error !== undefined) throw error;
      return events;
    };
    const onHost = (path: string) => readFileSync(join(under().siteFolder(), path), "utf8");

    it("publishes, then sends only what changed and removes what the site dropped", async () => {
      const first = await publish(SITE);
      expect(first.at(-1)).toMatchObject({ type: "published", uploaded: 3, removed: 0 });
      expect(onHost("assets/css/site.css")).toBe("body {}");
      expect(JSON.parse(onHost(MANIFEST_FILE)).files).toHaveProperty("index.html");

      const { "about.html": _dropped, ...rest } = SITE;
      const second = await publish({ ...rest, "index.html": "<p>Home, v2</p>" });

      expect(second.filter((event) => event.type === "uploading")).toEqual([
        { type: "uploading", path: "index.html", done: 0, total: 1 },
      ]);
      expect(second.at(-1)).toEqual({
        type: "published",
        url: "https://bakery.example/",
        uploaded: 1,
        unchanged: 1,
        removed: 1,
      });
      // Replaced, on a server whose rename won't overwrite too.
      expect(onHost("index.html")).toBe("<p>Home, v2</p>");
      expect(existsSync(join(under().siteFolder(), "about.html"))).toBe(false);
      // No upload file is left beside the files it replaced.
      const left = readdirSync(under().siteFolder()).filter((file) =>
        file.endsWith(".webforge-upload"),
      );
      expect(left).toEqual([]);
    });

    it("writes its rules into the host's .htaccess when asked, keeping the host's own (5.15)", async () => {
      const { publisher, destination, password } = under();
      writeFileSync(join(under().siteFolder(), ".htaccess"), "Options -Indexes\n");
      const rules = "<IfModule mod_rewrite.c>\nRewriteEngine On\n</IfModule>";
      const publishRules = async (htaccess: string | undefined) => {
        const output = { ...build(SITE), ...(htaccess === undefined ? {} : { htaccess }) };
        const asked = { ...destination(), redirectRules: true };
        const { error } = await run(
          publisher(password).publish(output, asked, AbortSignal.timeout(30_000)),
        );
        if (error !== undefined) throw error;
      };

      await publishRules(rules);
      expect(onHost(".htaccess")).toMatch(
        /^# BEGIN Webforge redirects\n[\s\S]*RewriteEngine On\n<\/IfModule>\n# END Webforge redirects\n\nOptions -Indexes\n$/,
      );
      // No old addresses now: the block goes, and the host's own line stays.
      await publishRules(undefined);
      expect(onHost(".htaccess")).toBe("Options -Indexes\n");
    });

    it("leaves files Webforge didn't put there alone", async () => {
      writeFileSync(join(under().siteFolder(), "their-notes.txt"), "keep me");

      await publish({ "index.html": "<p>Home, v3</p>" });

      expect(onHost("their-notes.txt")).toBe("keep me");
    });

    it("keeps the live site whole when cancelled mid-publish", async () => {
      await publish(SITE);
      const { publisher, destination, password } = under();
      const controller = new AbortController();
      const changed = Object.fromEntries(
        Object.entries(SITE).map(([path, text]) => [path, `${text} v9`]),
      );

      const { error } = await run(
        (async function* () {
          for await (const event of publisher(password).publish(
            build(changed),
            destination(),
            controller.signal,
          )) {
            // Cancelled as the first file starts, so it's cut off mid-transfer or before it.
            if (event.type === "uploading") controller.abort();
            yield event;
          }
        })(),
      );

      expect(error).toMatchObject({ name: "PublishError", code: "cancelled", partWay: false });
      // The pages are the published ones: the home page goes last and was never reached.
      expect(onHost("index.html")).toBe("<p>Home</p>");
      expect(onHost("about.html")).toBe("<p>About</p>");
    });

    /** Every file on the host but the manifest, which has the time in it, and half-sent ones. */
    const everyFile = () =>
      Object.fromEntries(
        readdirSync(under().siteFolder(), { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile() && entry.name !== MANIFEST_FILE)
          .filter(({ name }) => !name.endsWith(".webforge-upload"))
          .map(({ parentPath, name }) => join(parentPath, name))
          .sort()
          .map((path) => [path, readFileSync(path, "utf8")]),
      );
    /** What replaces {@link SITE}: files changed, one added and two dropped. */
    const NEXT = {
      "index.html": "<p>Home, next</p>",
      "offers.html": "<p>Offers</p>",
      "assets/css/site.css": "body { color: red }",
    };
    const EARLIER = { ...SITE, "assets/old.css": "old {}" };

    // FTP's library doesn't always say that it was the network.
    const DROPPED = expect.stringMatching(/^(network|failed)$/);

    it.each([
      { how: "Cancel", code: "cancelled" },
      { how: "a dropped connection", code: DROPPED },
    ])(
      "puts every file of the earlier version back after $how at any file (#3177)",
      async ({ how, code }) => {
        const { publisher, destination, password, server } = under();
        await publish(EARLIER);
        const before = everyFile();
        // After the first of the three files, then after the second.
        for (const sent of [1, 2]) {
          const controller = new AbortController();
          const stopped = publisher(password).publish(
            build(NEXT),
            destination(),
            controller.signal,
          );

          const { error } = await run(
            (async function* () {
              for await (const event of stopped) {
                yield event;
                if (event.type !== "uploading" || event.done !== sent) continue;
                if (how === "Cancel") controller.abort();
                else server().drop();
              }
            })(),
          );

          expect(error).toMatchObject({ name: "PublishError", code, partWay: true });
          expect(everyFile()).not.toEqual(before);
          await publish(EARLIER);
          expect(everyFile()).toEqual(before);
        }
      },
    );

    /** Has the server hold requests as `next` says, until the test ends. */
    const hold = (next: (request: string) => Promise<unknown> | undefined) => {
      const { server } = under();
      server().hold(next);
      onTestFinished(() => server().hold());
    };
    /** The request that renames a file into its place: OpenSSH's, plain SFTP's, or FTP's. */
    const renames = (request: string) => /^(EXTENDED|RENAME|RNTO)$/.test(request);
    const never = new Promise<never>(() => undefined);
    // The renames of NEXT over EARLIER: the list, the three files, the list for the removals, and
    // the list as it ends.
    const IN_TIME = 3;
    const LATE = 5;

    it.each([
      { stop: "a cancel, the host silent,", rename: IN_TIME, cancel: true, code: "cancelled" },
      {
        stop: "a cancel as it drops",
        rename: IN_TIME,
        cancel: true,
        drop: true,
        code: "cancelled",
      },
      { stop: "a dropped connection", rename: IN_TIME, drop: true, code: DROPPED },
      { stop: "a late cancel, the host silent,", rename: LATE, cancel: true, code: "timeout" },
      {
        stop: "a late cancel as it drops",
        rename: LATE,
        cancel: true,
        drop: true,
        code: DROPPED,
      },
    ])(
      "ends at $stop in rename $rename, and is then put right (#3177)",
      async ({ rename, cancel, drop, code }) => {
        await publish(EARLIER);
        const before = everyFile();
        const { publisher, destination, password, server } = under();
        const controller = new AbortController();
        let renamed = 0;
        hold((request) => {
          if (!renames(request)) return undefined;
          renamed += 1;
          if (renamed !== rename) return undefined;
          if (cancel) controller.abort();
          if (drop) server().drop();
          return never;
        });

        const { error } = await run(
          publisher(password, { quietMs: 300 }).publish(
            build(NEXT),
            destination(),
            controller.signal,
          ),
        );

        expect(error).toMatchObject({ name: "PublishError", code, partWay: true });
        server().hold();
        await publish(EARLIER);
        expect(everyFile()).toEqual(before);
      },
    );

    it("ends when the connection drops as it looks for an .htaccess it needn't have (#3177)", async () => {
      await publish(EARLIER);
      const { publisher, destination, password, server } = under();
      let renamed = 0;
      hold((request) => {
        if (renames(request)) renamed += 1;
        // The first file opened, or asked for, once the list and the three files are there.
        if (renamed !== 4 || !/^(OPEN|RETR)$/.test(request)) return undefined;
        server().drop();
        return never;
      });

      const { error } = await run(
        publisher(password).publish(build(NEXT), destination(), new AbortController().signal),
      );

      expect(error).toMatchObject({ name: "PublishError", code: DROPPED, partWay: true });
    });

    /** Publishes {@link NEXT} over {@link EARLIER}, calling `then` as the first old file goes. */
    const cancelledAtRemoval = async (then: () => void, quietMs?: number) => {
      await publish(EARLIER);
      const { publisher, destination, password, siteFolder } = under();
      const controller = new AbortController();
      const movedOn = () => {
        if (controller.signal.aborted || existsSync(join(siteFolder(), "about.html"))) return;
        controller.abort();
        then();
      };
      const outcome = await run(
        publisher(password, quietMs === undefined ? {} : { quietMs }).publish(
          build(NEXT),
          destination(),
          controller.signal,
          movedOn,
        ),
      );
      expect(controller.signal.aborted).toBe(true);
      return outcome;
    };

    it("finishes when it's cancelled after the last file, leaving nothing over (#3177)", async () => {
      const { events, error } = await cancelledAtRemoval(() => undefined);

      expect(error).toBeUndefined();
      expect(events.at(-1)).toMatchObject({ type: "published", uploaded: 3, removed: 2 });
      const late = everyFile();
      expect(Object.keys(late).some((path) => /about\.html|old\.css/.test(path))).toBe(false);
      expect(Object.keys(JSON.parse(onHost(MANIFEST_FILE)).files).sort()).toEqual(
        Object.keys(NEXT).sort(),
      );
    });

    it("gives up on a host that stops answering after such a cancel (#3177)", async () => {
      let silentSince = 0;
      const { error } = await cancelledAtRemoval(() => {
        silentSince = performance.now();
        under().server().silence();
      }, 300);

      expect(error).toMatchObject({ name: "PublishError", code: "timeout", partWay: true });
      expect(performance.now() - silentSince).toBeLessThan(
        shortLimit(8_000, "ends before the 10 seconds a request to the host may take here"),
      );
      const sent = await publish(NEXT);
      expect(sent.at(-1)).toMatchObject({ type: "published", removed: 2 });
    });

    it("waits, after such a cancel, for a host that's slow but answers (#3177)", async () => {
      // Every answer comes in time, though a file takes several.
      const { events, error } = await cancelledAtRemoval(() => {
        hold(() => new Promise((resolve) => setTimeout(resolve, 250)));
      }, 400);

      expect(error).toBeUndefined();
      expect(events.at(-1)).toMatchObject({ type: "published", removed: 2 });
    });

    describe("a host that refuses a change (#3197, #2949)", () => {
      /**
       * Has the server refuse to remove or write the site's files at `paths`, until the test ends. A
       * file is written under its upload name.
       */
      const refusing = (change: "remove" | "write", ...paths: string[]) => {
        const { server } = under();
        const requests = { remove: /^(DELE|REMOVE)$/, write: /^(STOR|OPEN)$/ };
        const copyOf = (path: string) => (path === ".htaccess" ? RULES_COPY : uploadPathFor(path));
        const refused = new Set(
          paths.map((path) => `/site/${change === "write" ? copyOf(path) : path}`),
        );
        server().refuse((request, path) => requests[change].test(request) && refused.has(path));
        onTestFinished(() => server().refuse());
      };
      const listed = () =>
        JSON.parse(onHost(MANIFEST_FILE)).files as Readonly<Record<string, string>>;
      const there = (path: string) => existsSync(join(under().siteFolder(), path));
      const MORE = { ...EARLIER, "files/menu.pdf": "menu" };

      it("finishes without the files it may not remove, says which, and removes them once it may", async () => {
        await publish(MORE);
        refusing("remove", "about.html", "files/menu.pdf", "assets/old.css");
        const files = { "index.html": NEXT["index.html"], "offers.html": NEXT["offers.html"] };

        const last = (await publish(files)).at(-1);

        expect(last).toMatchObject({ type: "published", uploaded: 2, removed: 1 });
        const refused = ["about.html", "assets/old.css", "files/menu.pdf"];
        expect([...((last as { refused?: string[] }).refused ?? [])].sort()).toEqual(refused);
        expect(refused.every(there)).toBe(true);
        expect(onHost("index.html")).toBe(NEXT["index.html"]);
        // Still listed, as not known to be there as it was sent, so it's tried again.
        for (const path of refused) expect(listed()[path]).toBe("0".repeat(40));

        // Nothing else to do next time, and still refused: it says so again.
        const again = (await publish(files)).at(-1);
        expect(again).toMatchObject({ uploaded: 0, removed: 0, nothingChanged: true });
        expect(again).toHaveProperty("refused.length", 3);

        under().server().refuse();
        const allowed = (await publish(files)).at(-1);
        expect(allowed).toMatchObject({ uploaded: 0, removed: 3 });
        expect(allowed).not.toHaveProperty("refused");
        expect(allowed).not.toHaveProperty("nothingChanged");
        expect(refused.some(there)).toBe(false);
        expect(Object.keys(listed()).sort()).toEqual(Object.keys(files).sort());
      });

      it("takes a file that's gone already for removed, its folder there or not", async () => {
        const { "about.html": _about, ...kept } = EARLIER;
        await publish({ ...MORE, "assets/deep/er/old.css": "old" });
        for (const path of ["about.html", "files", "assets/deep"]) {
          rmSync(join(under().siteFolder(), path), { recursive: true });
        }

        const last = (await publish(kept)).at(-1);

        expect(last).toMatchObject({ uploaded: 0, removed: 3, nothingChanged: true });
        expect(last).not.toHaveProperty("refused");
        expect(Object.keys(listed()).sort()).toEqual(Object.keys(kept).sort());
      });

      it.each([
        { what: "every file", refused: ["about.html", "assets/old.css"], removed: 0 },
        { what: "one of them", refused: ["assets/old.css"], removed: 1 },
      ])(
        "finishes a publish cancelled as it removes files, refused $what",
        async ({ refused, removed }) => {
          await publish(EARLIER);
          refusing("remove", ...refused);
          const { publisher, destination, password } = under();
          const controller = new AbortController();
          const { "about.html": _about, "assets/old.css": _old, ...kept } = EARLIER;
          let asked = false;
          hold((request) => {
            asked ||= /^(DELE|REMOVE)$/.test(request);
            if (asked) controller.abort();
            return undefined;
          });

          const { events, error } = await run(
            publisher(password).publish(build(kept), destination(), controller.signal),
          );

          expect(controller.signal.aborted).toBe(true);
          expect(error).toBeUndefined();
          const last = events.at(-1);
          expect(last).toMatchObject({ type: "published", uploaded: 0, removed, refused });
          expect((last as { nothingChanged?: true }).nothingChanged).toBe(
            removed === 0 ? true : undefined,
          );
        },
      );

      const RULES = "<IfModule mod_rewrite.c>\nRewriteEngine On\n</IfModule>";
      /** Publishes `files`, with `htaccess` as the build's rules, the setting for them `on` or off. */
      const publishRules = (files: Record<string, string>, on: boolean, htaccess?: string) => {
        const { publisher, destination, password } = under();
        return run(
          publisher(password).publish(
            { ...build(files), ...(htaccess === undefined ? {} : { htaccess }) },
            { ...destination(), redirectRules: on },
            AbortSignal.timeout(30_000),
          ),
        );
      };

      it("says the host refused its .htaccess, and finishes once the setting is off", async () => {
        rmSync(join(under().siteFolder(), ".htaccess"), { force: true });
        await publish(EARLIER);
        refusing("write", ".htaccess");

        const stopped = await publishRules(NEXT, true, RULES);

        expect(stopped.error).toMatchObject({ code: "rules-refused", partWay: true });
        // The pages were sent, and the old ones are still there.
        expect(onHost("index.html")).toBe(NEXT["index.html"]);
        expect(there("about.html")).toBe(true);

        const finished = await publishRules(NEXT, false, RULES);
        expect(finished.error).toBeUndefined();
        expect(finished.events.at(-1)).toMatchObject({ type: "published", removed: 2 });
        expect(there("about.html")).toBe(false);
      });

      it("says so of an .htaccess it may not remove, which it leaves with the setting off", async () => {
        rmSync(join(under().siteFolder(), ".htaccess"), { force: true });
        expect((await publishRules(EARLIER, true, RULES)).error).toBeUndefined();
        refusing("remove", ".htaccess");

        const stopped = await publishRules(NEXT, true);

        expect(stopped.error).toMatchObject({ code: "rules-refused", partWay: true });
        const finished = await publishRules(NEXT, false);
        expect(finished.error).toBeUndefined();
        expect(finished.events.at(-1)).toMatchObject({ type: "published", removed: 2 });
        expect(onHost(".htaccess")).toContain(RULES);
        // The one thing left to change, refused: nothing did.
        const nothing = await publishRules(NEXT, false);
        expect(nothing.events.at(-1)).toMatchObject({ removed: 0, nothingChanged: true });
      });

      // Such a host filters names as a file is renamed, but not as it's removed.
      it.each([
        { redirects: "on", on: true },
        { redirects: "off", on: false },
      ])(
        "never loses the .htaccess of a host that refuses to rename over it, redirects $redirects",
        async ({ on }) => {
          const { server, siteFolder } = under();
          const htaccess = join(siteFolder(), ".htaccess");
          const upload = RULES_COPY;
          onTestFinished(() => {
            server().refuse();
            rmSync(htaccess, { force: true });
          });
          rmSync(htaccess, { force: true });
          const own = "AuthType Basic";
          writeFileSync(htaccess, own);
          expect((await publishRules(EARLIER, true, RULES)).error).toBeUndefined();
          const before = onHost(".htaccess");
          expect(before).toContain(own);

          /** Refuses the rename, and with `all`, to write over the file as well. */
          const refuseRename = (all: boolean) => {
            let opened = 0;
            server().refuse((request, path) => {
              if (request === "EXTENDED") return true;
              if (request === "RNTO") return path === "/site/.htaccess";
              if (request === "RENAME") return path === `/site/${upload}`;
              if (!all || path !== "/site/.htaccess") return false;
              // SFTP opens it to read it first.
              if (request === "OPEN") opened += 1;
              return request === "STOR" || opened > 1;
            });
          };
          const rules = on ? RULES.replace("On", "On\n# New") : undefined;

          // Nor written over: it's whole, and nothing of it is left beside it.
          refuseRename(true);
          const refused = await publishRules(EARLIER, on, rules);
          if (on) expect(refused.error).toMatchObject({ code: "rules-refused", partWay: true });
          else {
            expect(refused.events.at(-1)).toMatchObject({ type: "published" });
            // Asked to change it, the host refused, and it's read again to be sure.
            expect(refused.events.at(-1)).toHaveProperty("nothingChanged", true);
          }
          expect(onHost(".htaccess")).toBe(before);
          expect(there(upload)).toBe(false);

          refuseRename(false);
          const written = await publishRules(EARLIER, on, rules);
          expect(written.error).toBeUndefined();
          expect(onHost(".htaccess")).toContain(own);
          expect(onHost(".htaccess").includes("# New")).toBe(on);
          expect(onHost(".htaccess").includes("RewriteEngine")).toBe(on);
          expect(there(upload)).toBe(false);
        },
      );

      it("stops at a file far larger than any it put there, whichever it is", async () => {
        const { publisher, destination, password, siteFolder } = under();
        const htaccess = join(siteFolder(), ".htaccess");
        onTestFinished(() => rmSync(htaccess, { force: true }));
        rmSync(htaccess, { force: true });
        await publish(EARLIER);
        const publishing = async () => {
          const { error } = await run(
            publisher(password, { maxReadBytes: 2_000 }).publish(
              build(NEXT),
              destination(),
              AbortSignal.timeout(30_000),
            ),
          );
          return error;
        };
        // It doesn't ask for its rules, so any other failure to read this is passed over.
        writeFileSync(htaccess, "#".repeat(2_001));
        expect(await publishing()).toMatchObject({ code: "too-large", partWay: true });
        writeFileSync(htaccess, "#".repeat(2_000));
        expect(await publishing()).toBeUndefined();

        const manifest = onHost(MANIFEST_FILE);
        writeFileSync(join(siteFolder(), MANIFEST_FILE), manifest.padEnd(2_001));
        expect(await publishing()).toMatchObject({ code: "too-large", partWay: false });
        writeFileSync(join(siteFolder(), MANIFEST_FILE), manifest);
      });
    });

    it("tells a wrong password, a missing folder and an unreachable host apart", async () => {
      const { publisher, destination, password } = under();
      const dest = destination();

      expect(await publisher(password).test(dest)).toEqual({ ok: true });
      expect(await publisher("wrong").test(dest)).toEqual({ ok: false, code: "unauthorized" });
      expect(await publisher(password).test({ ...dest, folder: "/nowhere" })).toEqual({
        ok: false,
        code: "not-found",
      });
      expect(await publisher(password).test({ ...dest, port: 1 })).toEqual({
        ok: false,
        code: "network",
      });
    });

    it("never puts the password in an error", async () => {
      const { publisher, destination } = under();

      const { error } = await run(
        publisher("wrong-secret").publish(build(SITE), destination(), AbortSignal.timeout(30_000)),
      );

      expect(error).toMatchObject({ code: "unauthorized" });
      expect(String((error as Error).message)).not.toContain("wrong-secret");
    });
  });
}
