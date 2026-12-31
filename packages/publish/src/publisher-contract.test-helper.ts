import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { shortLimit } from "@webforge/test-utils/vitest";
import { describe, expect, it, onTestFinished } from "vitest";
import type { BuildOutput, PublishEvent, Publisher } from "./publisher.js";
import { MANIFEST_FILE } from "./remote-folder.js";

// What every publisher to a host's folder promises (0.3, #991), run against each one with a real
// server of its kind (FTP, SFTP): it sends only what changed, leaves the host's other files alone,
// keeps the live site whole when cancelled, tells its failures apart, and never says the password.

/** A destination whose folder and port a test can change. */
type FolderDestination = { readonly folder: string; readonly port?: number };

/** A publisher under test, read once its server has started (`beforeAll`). */
export type PublisherUnderTest<D extends FolderDestination> = {
  /** The publisher signing in with `password`; `quietMs` as its options have it. */
  readonly publisher: (password: string, quietMs?: number) => Publisher<D>;
  /** The test server's site folder, as a destination names it. */
  readonly destination: () => D;
  /** Where the test server keeps the site's files on disk. */
  readonly siteFolder: () => string;
  /** The password the test server takes. */
  readonly password: string;
  /**
   * The test server, for a test to drop its connections, have them answer nothing more, or hold a
   * request by its name until what's given for it settles.
   */
  readonly server: () => {
    drop(): void;
    silence(): void;
    hold(next?: (request: string) => Promise<unknown> | undefined): void;
  };
};

const bytes = (text: string) => new TextEncoder().encode(text);

/** A site's files, as the export builds them. */
const build = (files: Record<string, string>): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])),
});

/** Runs a publish to its end: its events, or the error it stopped with. */
async function run(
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
          publisher(password, 300).publish(build(NEXT), destination(), controller.signal),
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
        publisher(password, quietMs).publish(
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
