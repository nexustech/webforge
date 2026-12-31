// @vitest-environment happy-dom
import { isTestOrStory, type SourceFile, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";
import { answersByKind } from "../../../shared/ipc/contract-kit.test-helper.js";
import type { IpcEntry } from "../../../shared/ipc-api.js";
import { internalChannels, ipcDomains, windowChannels } from "../../../shared/ipc-contract.js";
import type { CallRow } from "./call-row.test-helper.js";
import { CALLS, INTERNAL_CALLS, WINDOW_CALLS } from "./call-table.test-helper.js";

// Every call to main says when it fails (#3100): how many are tried so far, each by its domain's own
// test (`<domain>.test.tsx`), and the rows that say a call needn't be held to what they say.

/**
 * How many calls somebody waits for that no entry covers. It only goes down, as #3038's parts 2 and
 * 3 write entries: a new call is covered as it's added. When two pull requests each change it, count
 * the rows again after merging (this test says how many there are); never add the two changes up.
 */
const NOT_COVERED_YET = 34;

type Call = {
  readonly domain: string;
  readonly method: string;
  readonly contract: IpcEntry;
  readonly row: CallRow;
  /** How its domain's test file tries its entries. */
  readonly triedBy: string;
};

type Domains = Readonly<Record<string, Readonly<Record<string, IpcEntry>>>>;
type Table = Readonly<Record<string, Readonly<Record<string, CallRow>>>>;

/** The calls of `domains`, named `channels` in the contract, each with its row in `table`. */
const callsOf = (
  channels: string,
  domains: Domains,
  table: Table,
  rows: (domain: string) => string,
): readonly Call[] =>
  Object.entries(domains).flatMap(([domain, contracts]) =>
    Object.entries(contracts).map(([method, contract]) => {
      const row = table[domain]?.[method];
      if (row === undefined) throw new Error(`${domain}.${method} has no row`);
      const triedBy = `describeCalls("${domain}", ${channels}.${domain}, ${rows(domain)});`;
      return { domain, method, contract, row, triedBy };
    }),
  );

const calls: readonly Call[] = [
  ...callsOf("ipcDomains", ipcDomains, CALLS, (domain) => `${domain}Rows`),
  ...callsOf(
    "internalChannels",
    internalChannels,
    INTERNAL_CALLS,
    (domain) => `${domain}InternalRows`,
  ),
  ...callsOf("windowChannels", windowChannels, WINDOW_CALLS, (domain) => `${domain}WindowRows`),
];

const covered = calls.flatMap(({ row, ...call }) =>
  typeof row === "object" && "covered" in row ? { ...call, entries: row.covered } : [],
);
const notCovered = calls.filter(({ row }) => row === "not covered yet");
const waitedFor = covered.length + notCovered.length;

describe(`every call says when it goes wrong: ${covered.length} of the ${waitedFor} someone waits for (#3100)`, () => {
  it("tries each domain that has entries, in a test file of its own", () => {
    const tests = new Map(
      sourcesMatching(import.meta.dirname, "describeCalls(", ["*.test.tsx"], { fixed: true }).map(
        ({ path, text }) => [path, text],
      ),
    );
    const untried = covered.flatMap(({ domain, method, triedBy }) =>
      tests.get(`${domain}.test.tsx`)?.includes(triedBy)
        ? []
        : [`${domain}.${method}: ${domain}.test.tsx has no ${triedBy}`],
    );
    expect(untried).toEqual([]);
  });

  // Still to do, in every run's summary, so the check never looks finished before it is.
  for (const domain of Object.keys(ipcDomains)) {
    const left = notCovered.filter((call) => call.domain === domain);
    if (left.length > 0) {
      it.todo(
        `${domain}: ${left.length} not covered yet (${left.map((call) => call.method).join(", ")})`,
      );
    }
  }

  it("counts the calls that aren't covered yet, which only go down", () => {
    expect(notCovered).toHaveLength(NOT_COVERED_YET);
  });
});

/** The kinds of answer that say it failed. */
const FAILURES = new Set(["failed", "not ok", "false"]);

/** Each reason `row` gives: why it needn't be covered, or what its entries excuse. */
const reasonsOf = (row: Exclude<CallRow, string>): readonly string[] => {
  if ("notUsed" in row) return [row.notUsed];
  if ("nobodyWaits" in row) return [row.why];
  return row.covered.flatMap(({ long, excused = [], alsoWell = {} }) => [
    ...Object.values(alsoWell),
    ...(long !== undefined && "noStop" in long ? [long.noStop] : []),
    ...excused.map(({ why }) => why),
  ]);
};

/** `text` without its comments, which name calls they don't make. */
const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/**
 * The files of `sources` that may make `domain`'s call `method`: their code names both, the domain as
 * an API (`api.fonts`, `FontsApi`, `{ fonts } = api`), as a site has `components` and `fonts` of its
 * own. A call taken out of its API (`const { list } = api.fonts`) is seen. A file that is handed the
 * API and never names its domain isn't.
 */
const mayCall = (sources: readonly SourceFile[], domain: string, method: string): string[] => {
  const named = new RegExp(`\\b${method}\\b`);
  const typeName = `${domain.charAt(0).toUpperCase()}${domain.slice(1)}Api`;
  const asApi = new RegExp(
    `\\b(api|webforge)\\??\\.${domain}\\b|\\b(${domain}Api|${typeName})\\b|\\{[^{}]*\\b${domain}\\b[^{}]*\\} = [\\w.]*\\b(api|webforge)\\b`,
  );
  return sources
    .map(({ path, text }) => ({ path, code: withoutComments(text) }))
    .filter(({ code }) => named.test(code) && asApi.test(code))
    .map(({ path }) => path);
};

describe("a row that says a call needn't be covered (#3100)", () => {
  it("is wrong about one that isn't used once the editor names it", () => {
    const renderer = `${import.meta.dirname}/../..`;
    const used = calls.flatMap(({ domain, method, row }) => {
      if (typeof row !== "object" || !("notUsed" in row)) return [];
      const sources = sourcesMatching(renderer, `\\b${method}\\b`, ["*.ts", "*.tsx"]).filter(
        ({ path }) => !isTestOrStory(path) && !path.startsWith("testing/"),
      );
      return mayCall(sources, domain, method).map((path) => `${domain}.${method} in ${path}`);
    });
    expect(used, "used now: give the call an entry (docs/extending.md, IPC domains)").toEqual([]);
  });

  it("sees a call made, taken out of its API or passed on, but not one behind another name", () => {
    const seen = (text: string) => mayCall([{ path: "a.ts", text }], "fonts", "list").length > 0;

    expect(seen("await api.fonts.list()")).toBe(true);
    expect(seen("const { list } = api.fonts; await list();")).toBe(true);
    expect(seen('type Props = { api: Pick<FontsApi, "list"> };')).toBe(true);
    expect(seen("useLoaded(key, api.fonts.list, options)")).toBe(true);
    expect(seen("const { fonts } = window.webforge; fonts.list();")).toBe(true);
    expect(seen("await api.themes.list()")).toBe(false);
    // A site's own fonts, and a comment.
    expect(seen("document.fonts.map(list)")).toBe(false);
    expect(seen("// As api.fonts.list gives them.\nconst fonts = [];")).toBe(false);
    // The limit: handed the API, and naming its domain nowhere.
    expect(seen("({ api }) => api.list()")).toBe(false);
  });

  it("says who hears of a failure the call can answer", () => {
    const unheard = calls.flatMap(({ domain, method, contract, row }) =>
      typeof row === "object" &&
      "nobodyWaits" in row &&
      row.failureHeardBy === undefined &&
      answersByKind(contract.response).some(({ kind }) => FAILURES.has(kind))
        ? `${domain}.${method}`
        : [],
    );
    expect(unheard).toEqual([]);
  });

  it("gives its reason, as an entry does for what it excuses", () => {
    const silent = calls.flatMap(({ domain, method, row }) => {
      if (typeof row !== "object") return [];
      return reasonsOf(row).some((why) => why.trim().length < 20) ? `${domain}.${method}` : [];
    });
    expect(silent).toEqual([]);
  });
});
