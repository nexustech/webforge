import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { OLD_RULES_COPY, RULES_COPY } from "./codes.js";
import { HTACCESS_FILE, withRedirectRules } from "./htaccess.js";
import { build, type PublisherUnderTest, run } from "./publisher-contract.test-helper.js";
import { MANIFEST_FILE } from "./remote-folder.js";

// What every folder publisher promises of the host's .htaccess (#3249), against a real server of its
// kind: one it can't read is left alone, and one left part-written is put right from its copy.

const FILES = { "index.html": "<p>Home</p>", "about.html": "<p>About</p>" };
const OWN = "AuthType Basic\nRequire valid-user\n";
const RULES = "<IfModule mod_rewrite.c>\nRewriteEngine On\n</IfModule>";
const NEXT_RULES = RULES.replace("On", "On\n# New");
/** The owner's file with Webforge's block in it, as the first publish leaves it. */
const PUBLISHED = withRedirectRules(OWN, RULES) as string;
const ON = {
  redirects: "on",
  on: true,
  rules: NEXT_RULES,
  next: withRedirectRules(OWN, NEXT_RULES),
};
const OFF = { redirects: "off", on: false, rules: RULES, next: OWN };

/** The requests of each protocol that read a file, and that write or rename to one. */
const READS = /^(RETR|OPEN)$/;
const RENAMES = /^(EXTENDED|RENAME|RNTO)$/;
const REMOVES = /^(DELE|REMOVE)$/;

/** The tests every folder publisher passes, against the server `under` names. */
export function describeRulesContract<D extends { readonly folder: string }>(
  name: string,
  under: () => PublisherUnderTest<D>,
): void {
  describe(`${name}: the host's .htaccess (#3249)`, () => {
    const at = (path: string) => join(under().siteFolder(), path);
    const onHost = (path: string) => readFileSync(at(path), "utf8");
    const put = (path: string, text: string) => writeFileSync(at(path), text);
    const copies = () =>
      readdirSync(under().siteFolder()).filter((path) => path.endsWith(".webforge-upload"));
    /** Publishes {@link FILES}, or `files`, with `rules` as the build's, the setting `on` or off. */
    const publish = async (on: boolean, rules?: string, files: Record<string, string> = FILES) => {
      const { publisher, destination, password } = under();
      const { events, error } = await run(
        publisher(password).publish(
          { ...build(files), ...(rules === undefined ? {} : { htaccess: rules }) },
          { ...destination(), redirectRules: on },
          AbortSignal.timeout(30_000),
        ),
      );
      return { last: events.at(-1), error };
    };
    /** Forgets what the host's list says is settled, as a publish that stopped leaves it. */
    const unsettle = () => {
      const { rulesSettled: _settled, ...list } = JSON.parse(onHost(MANIFEST_FILE));
      put(MANIFEST_FILE, JSON.stringify(list));
    };
    const allow = () => {
      under().server().refuse();
      under().server().cut();
    };
    /** Refuses to rename a file over `.htaccess`, and whatever else `also` says. */
    const refuseRename = (also: (request: string, path: string) => boolean = () => false) => {
      under()
        .server()
        .refuse((request, path) => {
          // SFTP names the file it renames, and OpenSSH's own rename only itself.
          const rename = RENAMES.test(request) && /htaccess|^\/?[^/]*@/.test(path);
          return rename || also(request, path);
        });
    };

    beforeEach(async () => {
      for (const path of [...copies(), HTACCESS_FILE]) rmSync(at(path), { force: true });
      put(HTACCESS_FILE, OWN);
      onTestFinished(() => {
        allow();
        for (const path of [...copies(), HTACCESS_FILE]) rmSync(at(path), { force: true });
      });
      expect((await publish(true, RULES)).error).toBeUndefined();
      expect(onHost(HTACCESS_FILE)).toBe(PUBLISHED);
      expect(copies()).toEqual([]);
    });

    it.each([
      { redirects: "on, with rules", on: true, rules: NEXT_RULES, stops: true },
      { redirects: "on, with none", on: true, rules: undefined, stops: false },
      { redirects: "off", on: false, rules: NEXT_RULES, stops: false },
    ])("leaves one it may not read, redirects $redirects", async ({ on, rules, stops }) => {
      under()
        .server()
        .refuse((request, path) => READS.test(request) && path === "/site/.htaccess");

      const { last, error } = await publish(on, rules);

      if (stops) expect(error).toMatchObject({ code: "rules-refused" });
      else expect(last).toMatchObject({ type: "published", nothingChanged: true });
      expect(onHost(HTACCESS_FILE)).toBe(PUBLISHED);
      expect(copies()).toEqual([]);
    });

    it("writes one where there's none", async () => {
      rmSync(at(HTACCESS_FILE));
      expect((await publish(true, RULES)).last).toMatchObject({ type: "published" });
      expect(onHost(HTACCESS_FILE)).toBe(withRedirectRules(undefined, RULES));
    });

    it("says the host refused when it won't take the copy, whose name Apache hides", async () => {
      // The name the message and the help give to the host's support.
      expect(RULES_COPY).toBe(".htaccess.webforge-upload");
      under()
        .server()
        .refuse((request, path) => /^(STOR|OPEN)$/.test(request) && path === `/site/${RULES_COPY}`);

      expect((await publish(true, NEXT_RULES)).error).toMatchObject({ code: "rules-refused" });
      expect(onHost(HTACCESS_FILE)).toBe(PUBLISHED);
    });

    it("leaves no copy on a host that refuses everything that names it", async () => {
      under()
        .server()
        .refuse((request, path) => request === "EXTENDED" || path === "/site/.htaccess");
      // Plain SFTP names only what it renames.
      if (name.startsWith("sftp")) refuseRename((_request, path) => path === "/site/.htaccess");

      expect((await publish(true, NEXT_RULES)).error).toMatchObject({ code: "rules-refused" });
      allow();
      expect(onHost(HTACCESS_FILE)).toBe(PUBLISHED);
      expect(copies()).toEqual([]);
    });

    it("empties a copy the host won't remove, says nothing, and removes it once it may", async () => {
      refuseRename((request, path) => REMOVES.test(request) && path === `/site/${RULES_COPY}`);

      const { last } = await publish(true, NEXT_RULES);

      expect(last).toMatchObject({ type: "published" });
      expect(onHost(HTACCESS_FILE)).toBe(ON.next);
      expect(onHost(RULES_COPY)).toBe("");
      allow();
      const again = (await publish(true, NEXT_RULES)).last;
      expect(again).toMatchObject({ type: "published", nothingChanged: true });
      expect(again).not.toHaveProperty("rulesPutBack");
      expect(copies()).toEqual([]);
    });

    const cuts = [ON, OFF].flatMap((how) =>
      [false, true].flatMap((drop) =>
        ["first", "middle", "last"].map((byte) => ({
          ...how,
          byte,
          drop,
          fails: drop ? "the connection lost" : "the host failing",
        })),
      ),
    );
    it.each(cuts)(
      "keeps the whole copy when writing it stops at the $byte byte, $fails, redirects $redirects, and then puts it right",
      async ({ on, rules, next, byte, drop }) => {
        const whole = next as string;
        const after = { first: 0, middle: whole.length >> 1, last: whole.length - 1 }[byte] ?? 0;
        refuseRename();
        under()
          .server()
          .cut((path) => (path === "/site/.htaccess" ? { after, drop } : undefined));

        const stopped = await publish(on, rules);

        expect(stopped.error).toMatchObject({ code: "rules-unfinished", partWay: true });
        expect(onHost(HTACCESS_FILE)).toBe(whole.slice(0, after));
        expect(onHost(RULES_COPY)).toBe(whole);
        // And again, as it's put back.
        const again = await publish(on, rules);
        expect(again.error).toMatchObject({ code: "rules-unfinished", partWay: true });
        expect(onHost(RULES_COPY)).toBe(whole);

        under().server().cut();
        // With other rules by then, it's put back first and then changed.
        const { last } = await publish(true, RULES);
        expect(last).toMatchObject({ type: "published", rulesPutBack: true });
        expect(last).not.toHaveProperty("nothingChanged");
        expect(onHost(HTACCESS_FILE)).toBe(PUBLISHED);
        expect(copies()).toEqual([]);
        // Told once.
        const after2 = (await publish(true, RULES)).last;
        expect(after2).toMatchObject({ type: "published", nothingChanged: true });
        expect(after2).not.toHaveProperty("rulesPutBack");
      },
    );

    it("keeps the copy while the host won't let .htaccess be put back", async () => {
      put(RULES_COPY, PUBLISHED);
      put(HTACCESS_FILE, PUBLISHED.slice(0, 40));
      unsettle();
      let reads = 0;
      refuseRename((request, path) => {
        if (path !== "/site/.htaccess") return false;
        if (request === "OPEN") reads += 1;
        // SFTP opens it to read it first.
        return request === "STOR" || reads === 2;
      });

      const { error } = await publish(false, RULES);

      expect(error).toMatchObject({ code: "rules-unfinished", partWay: true });
      expect(onHost(RULES_COPY)).toBe(PUBLISHED);
    });

    it.each([
      { found: "a whole file", htaccess: PUBLISHED },
      { found: "one changed since", htaccess: `${PUBLISHED}# Mine\n` },
    ])("keeps $found beside a copy", async ({ htaccess }) => {
      put(HTACCESS_FILE, htaccess);
      put(RULES_COPY, `# Older\n${PUBLISHED}`);
      unsettle();

      const { last } = await publish(true, RULES);

      expect(last).toMatchObject({ type: "published" });
      expect(last).not.toHaveProperty("rulesPutBack");
      expect(onHost(HTACCESS_FILE)).toBe(htaccess);
      expect(copies()).toEqual([]);
      expect(JSON.parse(onHost(MANIFEST_FILE)).rulesSettled).toBe(true);
    });

    const cutShort = PUBLISHED.slice(0, 10);
    it.each(
      [true, false].flatMap((on) => [
        { on, beside: "a whole copy", path: RULES_COPY, copy: PUBLISHED, ends: "rules-unfinished" },
        // Neither says the file was being changed: a cut copy came before, and the old name after.
        { on, beside: "a cut copy", path: RULES_COPY, copy: cutShort, ends: undefined },
        {
          on,
          beside: "one of the old name",
          path: OLD_RULES_COPY,
          copy: PUBLISHED,
          ends: undefined,
        },
      ]),
    )("leaves one it may not read beside $beside, redirects on: $on", async (each) => {
      const { on, path, copy, ends } = each;
      put(HTACCESS_FILE, cutShort);
      put(path, copy);
      unsettle();
      under()
        .server()
        .refuse((request, asked) => READS.test(request) && asked === "/site/.htaccess");

      const { last, error } = await publish(on, NEXT_RULES);

      const code = ends ?? (on ? "rules-refused" : undefined);
      if (code === undefined) expect(last).toMatchObject({ type: "published" });
      else expect(error).toMatchObject({ code, oldCopy: false });
      expect(onHost(HTACCESS_FILE)).toBe(cutShort);
      expect(onHost(path)).toBe(copy);
      expect(JSON.parse(onHost(MANIFEST_FILE)).rulesSettled).toBeUndefined();
    });

    it.each([true, false])(
      "stops beside a copy it can't read, which may be the only whole one (redirects on: %s)",
      async (on) => {
        for (const [path, htaccess] of [
          [RULES_COPY, PUBLISHED.slice(0, 40)],
          [OLD_RULES_COPY, undefined],
        ] as const) {
          rmSync(at(HTACCESS_FILE), { force: true });
          if (htaccess !== undefined) put(HTACCESS_FILE, htaccess);
          put(path, PUBLISHED);
          unsettle();
          under()
            .server()
            .refuse((request, asked) => READS.test(request) && asked === `/site/${path}`);

          const { error } = await publish(on, NEXT_RULES);

          allow();
          const oldCopy = path === OLD_RULES_COPY;
          expect(error).toMatchObject({ code: "rules-unfinished", oldCopy });
          expect(onHost(path)).toBe(PUBLISHED);
          // Once it may be read, nothing was lost.
          expect((await publish(true, RULES)).last).toMatchObject({ rulesPutBack: true });
          expect(onHost(HTACCESS_FILE)).toBe(PUBLISHED);
        }
      },
    );

    it("removes a copy of the old name it can't read, beside a file that's there", async () => {
      put(OLD_RULES_COPY, `# Older\n${PUBLISHED}`);
      unsettle();
      under()
        .server()
        .refuse((request, path) => READS.test(request) && path === `/site/${OLD_RULES_COPY}`);

      expect((await publish(false, undefined)).last).toMatchObject({ type: "published" });
      expect(onHost(HTACCESS_FILE)).toBe(OWN);
      expect(copies()).toEqual([]);
    });

    it("says so when the host won't let the only copy, of the old name, be put back", async () => {
      rmSync(at(HTACCESS_FILE));
      put(OLD_RULES_COPY, PUBLISHED);
      unsettle();
      refuseRename();

      const { error } = await publish(false, undefined);

      expect(error).toMatchObject({ code: "rules-unfinished", oldCopy: true });
      expect(onHost(OLD_RULES_COPY)).toBe(PUBLISHED);
    });

    it.each([
      { found: "no file", htaccess: undefined, after: PUBLISHED, putBack: true },
      { found: "an empty file", htaccess: "", after: "", putBack: false },
      { found: "the start of it", htaccess: OWN, copy: `${OWN}# More\n`, after: OWN },
      { found: "a whole file", htaccess: PUBLISHED, after: PUBLISHED, putBack: false },
    ])("puts back a copy of the old name only where there's $found", async (each) => {
      rmSync(at(HTACCESS_FILE));
      if (each.htaccess !== undefined) put(HTACCESS_FILE, each.htaccess);
      put(OLD_RULES_COPY, each.copy ?? PUBLISHED);
      unsettle();

      const { last } = await publish(false, undefined);

      const expected = each.putBack === true ? OWN : withRedirectRules(each.after, undefined);
      expect(last).toMatchObject({ type: "published" });
      expect((last as { rulesPutBack?: true }).rulesPutBack).toBe(each.putBack || undefined);
      expect(onHost(HTACCESS_FILE)).toBe(expected);
      expect(copies()).toEqual([]);
    });

    it("leaves a missing file so for an empty copy, or one with only Webforge's lines", async () => {
      rmSync(at(HTACCESS_FILE));
      const own = withRedirectRules(undefined, RULES) as string;
      for (const copy of ["", own, own.slice(0, 10), own.slice(0, -20)]) {
        for (const path of [RULES_COPY, OLD_RULES_COPY]) {
          put(path, copy);
          unsettle();
          const { last } = await publish(false, undefined);
          expect(last).toMatchObject({ type: "published", nothingChanged: true });
          expect(last).not.toHaveProperty("rulesPutBack");
          expect(existsSync(at(HTACCESS_FILE))).toBe(false);
          expect(copies()).toEqual([]);
        }
      }
    });

    it("stops at a list it can't read, sending nothing, whoever's it is", async () => {
      const list = onHost(MANIFEST_FILE);
      onTestFinished(() => put(MANIFEST_FILE, list));
      for (const there of [list, list.replace(/"projectId": "[^"]+"/, '"projectId": "another"')]) {
        put(MANIFEST_FILE, there);
        under()
          .server()
          .refuse((request, path) => READS.test(request) && path === `/site/${MANIFEST_FILE}`);

        const { error } = await publish(true, RULES, { ...FILES, "index.html": "<p>New</p>" });

        allow();
        expect(error).toMatchObject({ code: "list-unreadable", partWay: false });
        expect(onHost("index.html")).toBe(FILES["index.html"]);
        expect(onHost(MANIFEST_FILE)).toBe(there);
      }
    });
  });
}
