import { join } from "node:path";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";
import { internalChannels, ipcDomains, ipcEvents, windowChannels } from "./shared/ipc-contract.js";

// Every record of IPC calls gets the contract kit's checks (#1987, anti-pattern 32): a call moved
// into a record of its own (the Help window's, media's internal call) lost them twice, silently,
// as its domain's contract test still ran for the record it named.

/** The repository, whose sources it reads. */
const ROOT = join(import.meta.dirname, "../../..");

/** The records a map in ipc-contract.ts lists (`media: mediaInternalChannels`), from its source. */
const recordsIn = (source: string, map: string): string[] => {
  const block = new RegExp(`export const ${map} = \\{([^}]*)\\}`).exec(source)?.[1] ?? "";
  return [...block.matchAll(/:\s*(\w+Channels)\b/g)].flatMap((match) => match[1] ?? []);
};

/** What a `/` follows when it opens a regular expression rather than dividing: a character… */
const REGEX_AFTER = new Set([..."(,=:[!&|?{};+-*%<>~^"]);

/** …or a keyword (`return /'/.test(s)`). */
const REGEX_AFTER_WORD = new Set([
  "return",
  "typeof",
  "case",
  "void",
  "delete",
  "throw",
  "in",
  "of",
  "yield",
  "await",
  "else",
  "instanceof",
  "new",
]);

/**
 * `source` without its comments, so a commented-out line counts for nothing. It reads the source
 * as a scanner would: a `//` or `/*` inside a string, a template (its `${…}` read as code) or a
 * regular expression (an address's `file:///`) isn't a comment, and a `/*` inside a line comment
 * opens nothing. Where it can't be sure of its reading (a quote or a regular expression still open
 * at the end of its line, a comment or a template at the end of the file), it throws rather than
 * risk counting a call that's commented out.
 *
 * Its one known limit: it takes a `/` after a `}` for a regular expression, so a division of an
 * object literal (`{…} / b`) would be misread. Nobody divides an object literal, and telling a
 * block's `}` from an object's would take a parser, which the app's tests don't have.
 */
function withoutComments(source: string): string {
  let at = 0;
  let kept = "";
  const misread = (what: string): never => {
    const line = source.slice(0, at).split("\n").length;
    throw new Error(`contract-checks can't read this source: ${what} on line ${line}`);
  };
  const regexMayStart = (): boolean => {
    const before = kept.trimEnd();
    // `i++ / b` divides: a postfix `++` or `--` ends a value, as a name does.
    if (/(?:\+\+|--)$/.test(before)) return false;
    const word = /(?:^|[^\w$.])(\w+)$/.exec(before)?.[1];
    return (
      before === "" || REGEX_AFTER.has(before.at(-1) ?? "") || REGEX_AFTER_WORD.has(word ?? "")
    );
  };
  /** Keeps the string opened at `at`, which a newline or the file's end leaves open. */
  const quoted = (): void => {
    const quote = source[at];
    const start = at;
    at += 1;
    while (source[at] !== quote) {
      if (at >= source.length || source[at] === "\n") misread(`a ${quote} string left open`);
      at += source[at] === "\\" ? 2 : 1;
    }
    at += 1;
    kept += source.slice(start, at);
  };
  /** Keeps the regular expression opened at `at`, with its flags. */
  const regex = (): void => {
    const start = at;
    let inClass = false;
    at += 1;
    while (inClass || source[at] !== "/") {
      if (at >= source.length || source[at] === "\n") misread("a regular expression left open");
      if (source[at] === "\\") at += 1;
      else if (source[at] === "[") inClass = true;
      else if (source[at] === "]") inClass = false;
      at += 1;
    }
    at += 1;
    while (/[\w$]/.test(source[at] ?? "")) at += 1;
    kept += source.slice(start, at);
  };
  /** Keeps the template opened at `at`, reading each `${…}` in it as code. */
  const template = (): void => {
    kept += "`";
    at += 1;
    while (source[at] !== "`") {
      if (at >= source.length) misread("a template left open");
      if (source.startsWith("${", at)) {
        kept += "${";
        at += 2;
        code(true);
        kept += "}";
        at += 1;
      } else {
        const step = source[at] === "\\" ? 2 : 1;
        kept += source.slice(at, at + step);
        at += step;
      }
    }
    kept += "`";
    at += 1;
  };
  /** Keeps code without its comments, to the file's end or, `inPlaceholder`, its closing `}`. */
  const code = (inPlaceholder: boolean): void => {
    let depth = 0;
    while (at < source.length) {
      const char = source[at] ?? "";
      if (source.startsWith("//", at)) {
        const end = source.indexOf("\n", at);
        at = end === -1 ? source.length : end;
      } else if (source.startsWith("/*", at)) {
        const end = source.indexOf("*/", at + 2);
        if (end === -1) misread("a comment left open");
        at = end + 2;
      } else if (char === '"' || char === "'") quoted();
      else if (char === "`") template();
      else if (char === "/" && regexMayStart()) regex();
      else {
        if (char === "{") depth += 1;
        if (char === "}") {
          if (inPlaceholder && depth === 0) return;
          depth -= 1;
        }
        kept += char;
        at += 1;
      }
    }
    if (inPlaceholder) misread("a template's ${ left open");
  };
  code(false);
  return kept;
}

/** The records a contract test's source runs `describeChannels` for. */
const coveredIn = (source: string): string[] =>
  [...withoutComments(source).matchAll(/describeChannels\(\s*"[^"]+",\s*(\w+)/g)].flatMap(
    (match) => match[1] ?? [],
  );

describe("every call's contract checks (#1987)", () => {
  it("counts only a describeChannels that runs, not one in a comment", () => {
    const source = [
      'describeChannels("media", mediaChannels);',
      '// describeChannels("media internal", mediaInternalChannels);',
      '/* describeChannels("help window", helpWindowChannels); */',
      "/*",
      ' describeChannels("old", oldChannels);',
      " */",
      'const link = "https://example.com/"; describeChannels("site", siteChannels);',
    ].join("\n");

    expect(coveredIn(source)).toEqual(["mediaChannels", "siteChannels"]);
  });

  it("reads past a // or /* in a string, a template, a regular expression or a line comment", () => {
    const source = [
      'const file = "file:///C:/shop.jpg"; describeChannels("clipboard", clipboardChannels);',
      "// reads ipc/*.test.ts",
      'describeChannels("fonts", fontsChannels);',
      'const slashes = /\\/\\//; describeChannels("posts", postsChannels);',
      'const path = `a/*b`; describeChannels("prefs", prefsChannels); // b*/',
      'const half = 1 / 2; describeChannels("themes", themesChannels);',
    ].join("\n");

    expect(coveredIn(source)).toEqual([
      "clipboardChannels",
      "fontsChannels",
      "postsChannels",
      "prefsChannels",
      "themesChannels",
    ]);
  });

  // From PR 2351's re-check: each line once opened a "string" at its lone quote, which ran on
  // over the next line, so the commented-out call below it counted.
  it.each([
    ["a regular expression after return", "return /'/.test(s);"],
    ["a regular expression after =>", 'const f = (s) => /"/.test(s);'],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a template's `${…}`, as source text the scanner reads
    ["a quote in a template's ${…}", 'const t = `${"`"}`;'],
    ["a division after a postfix ++", 'const n = i++ / b; // describeChannels("z", zChannels);'],
    ["a division after a postfix --", 'const n = i-- / b; // describeChannels("z", zChannels);'],
  ])("reads %s as one, and counts no commented-out call after it", (_, line) => {
    const source = [
      line,
      '// describeChannels("z", zChannels);',
      'describeChannels("a", aChannels);',
    ].join("\n");

    expect(coveredIn(source)).toEqual(["aChannels"]);
  });

  it.each([
    ["a quote it reads as a string's start", "if (ok) /'/.test(s);"],
    ["a string with no end", 'const s = "open;'],
    ["a comment with no end", "/* describeChannels"],
    ["a template with no end", "const t = `open;"],
  ])("throws at %s, rather than guess", (_, line) => {
    const source = [line, '// describeChannels("z", zChannels);'].join("\n");

    expect(() => coveredIn(source)).toThrow("contract-checks can't read this source");
  });

  it("runs describeChannels for every record the contract lists, so a moved call keeps its checks", () => {
    const [contract] = sourcesMatching(ROOT, "export const ipcDomains", [
      "apps/desktop/src/shared/ipc-contract.ts",
    ]);
    const listed = ["ipcDomains", "windowChannels", "internalChannels"].flatMap((map) =>
      recordsIn(withoutComments(contract?.text ?? ""), map),
    );
    // The domains' contract tests, where each block names its record.
    const covered = new Set(
      sourcesMatching(ROOT, "describeChannels(", ["apps/desktop/src/shared/ipc/*.test.ts"], {
        fixed: true,
      }).flatMap(({ text }) => coveredIn(text)),
    );

    // Every domain, window and internal record: a misread source would find fewer.
    expect(listed.length).toBe(
      Object.keys(ipcDomains).length +
        Object.keys(windowChannels).length +
        Object.keys(internalChannels).length,
    );
    expect(listed.filter((record) => !covered.has(record))).toEqual([]);
  });
});

/**
 * What marks a record of events: its `IpcEvent` check, as `docs/extending.md` says each has, with
 * or without `as const`, spaced as it may be.
 */
const EVENTS_MARK = /\}\s*(?:as\s+const\s+)?satisfies\s+Record<\s*string\s*,\s*IpcEvent\s*>/g;

/** Each record of events a domain's module declares, by the domain its file is named for. */
const eventRecordsDeclared = (sources: readonly { path: string; text: string }[]) =>
  sources.flatMap(({ path, text }) => {
    const domain = /([\w-]+)\.ts$/.exec(path)?.[1] ?? path;
    return [...text.matchAll(EVENTS_MARK)].map((mark) => {
      const before = text.slice(0, mark.index);
      const record = [...before.matchAll(/export const (\w+) = \{/g)].at(-1)?.[1] ?? "";
      return { domain, record };
    });
  });

/** The entries of ipc-contract.ts' `ipcEvents` (`app: appEvents`), from its source. */
const eventEntriesIn = (source: string) => {
  const block = /export const ipcEvents = \{([^}]*)\}/.exec(source)?.[1] ?? "";
  return [...block.matchAll(/(\w+):\s*(\w+)/g)].map(([, domain = "", record = ""]) => ({
    domain,
    record,
  }));
};

/** What's wrong with `listed` against the records `declared`: none when each is listed once. */
function eventRegistryFaults(
  listed: readonly { domain: string; record: string }[],
  declared: readonly { domain: string; record: string }[],
): string[] {
  const missing = declared
    .filter(({ record }) => !listed.some((entry) => entry.record === record))
    .map(({ domain, record }) => `${record}, of shared/ipc/${domain}.ts, isn't in ipcEvents`);
  const wrong = listed
    .filter(
      ({ domain, record }) => !declared.some((d) => d.domain === domain && d.record === record),
    )
    .map(
      ({ domain, record }) =>
        `ipcEvents.${domain} is ${record}, not a record of shared/ipc/${domain}.ts`,
    );
  return [...missing, ...wrong];
}

describe("the events registry (#2314)", () => {
  it("lists every record of events, each under the domain whose module declares it", () => {
    const [contract] = sourcesMatching(ROOT, "export const ipcEvents", [
      "apps/desktop/src/shared/ipc-contract.ts",
    ]);
    const listed = eventEntriesIn(withoutComments(contract?.text ?? ""));
    const declared = eventRecordsDeclared(
      sourcesMatching(ROOT, "IpcEvent", ["apps/desktop/src/shared/ipc/*.ts"], {
        fixed: true,
      }).filter(({ path }) => !isTestOrStory(path)),
    );

    // A misread source would find fewer.
    expect(listed).toHaveLength(Object.keys(ipcEvents).length);
    expect(eventRegistryFaults(listed, declared)).toEqual([]);
  });

  it("names a record left out, and an entry whose record isn't its domain's", () => {
    const declared = [
      { domain: "app", record: "appEvents" },
      { domain: "help", record: "helpEvents" },
    ];
    expect(eventRegistryFaults([{ domain: "app", record: "appEvents" }], declared)).toEqual([
      "helpEvents, of shared/ipc/help.ts, isn't in ipcEvents",
    ]);
    expect(
      eventRegistryFaults([...declared, { domain: "fonts", record: "appEvents" }], declared),
    ).toEqual(["ipcEvents.fonts is appEvents, not a record of shared/ipc/fonts.ts"]);
  });

  it("finds a record by its check, whatever its name, with or without `as const`", () => {
    const text = [
      "export const helpChannels = { a: 1 } as const;",
      "export const shown = {",
      '  show: { channel: "help:show", args: z.tuple([]) },',
      "} as const satisfies Record<string, IpcEvent>;",
      "export const closed = {",
      '  close: { channel: "help:close", args: z.tuple([]) },',
      "}  satisfies  Record< string, IpcEvent >;",
    ].join("\n");
    expect(eventRecordsDeclared([{ path: "apps/desktop/src/shared/ipc/help.ts", text }])).toEqual([
      { domain: "help", record: "shown" },
      { domain: "help", record: "closed" },
    ]);
  });
});
