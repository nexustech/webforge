import { isMessageKey } from "@webforge/i18n";
import { isComponentMessageKey } from "@webforge/i18n/components";
import { describe, expect, it } from "vitest";

/**
 * A failure dropped without a word: a `.catch(…)`, over any number of lines, whose arrow function
 * does nothing but answer an empty value, whatever it calls the error. Not one that does something
 * first, or a function named elsewhere: those are for a review to see.
 */
const EMPTY = String.raw`(?:undefined|null|false|void 0|""|''|\[\s*\]|\(\s*\{\s*\}\s*\))`;
const SILENT_CATCH = new RegExp(
  String.raw`\.catch\(\s*(?:async\s*)?(?:\([^()]*\)(?:\s*:[^=;]+?)?|\w+)\s*=>\s*` +
    String.raw`(?:${EMPTY}|\{\s*(?:return(?:\s+(?:${EMPTY}|\{\s*\}))?\s*;?\s*)?\})\s*,?\s*\)`,
  "g",
);

/** A `failed` that says something: `failed: undefined` is none. */
const SAYS_FAILED = /\bfailed\b(?!\s*:\s*undefined\b)/;

/**
 * A call that logs a failure and, by itself, tells nobody: every `reportFailure(…)`, and a
 * `callMain` or a `useLoaded` given no `failed`, or `failed: undefined`.
 */
const LOGS_ONLY = /(?<![\w.])(reportFailure|callMain|useLoaded)(?:<[^()]*>)?\(/g;

/**
 * `text` with each comment and string blanked out, an empty string aside, as long as it was, so
 * brackets can be counted.
 */
function codeOnly(text: string): string {
  const blank = (part: string) =>
    part.length === 2 && /^["']/.test(part) ? part : part.replace(/[^\n]/g, " ");
  return text.replace(
    /\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g,
    blank,
  );
}

/** The last argument of the call whose `(` is at `open` in `code`. */
function lastArgument(code: string, open: number): string {
  let depth = 0;
  let from = open + 1;
  let last = "";
  for (let at = open; at < code.length; at++) {
    const char = code[at] ?? "";
    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) depth--;
    if (depth === 0 || (depth === 1 && char === ",")) {
      const argument = code.slice(from, at);
      if (argument.trim() !== "") last = argument;
      if (depth === 0) return last;
      from = at + 1;
    }
  }
  return last;
}

/** The lines of `text`, from 0, where a failure is dropped or only logged. */
function quietLines(text: string): readonly number[] {
  const code = codeOnly(text);
  const lineAt = (index: number) => code.slice(0, index).split("\n").length - 1;
  const found = new Set<number>();
  for (const dropped of code.matchAll(SILENT_CATCH)) found.add(lineAt(dropped.index));
  for (const call of code.matchAll(LOGS_ONLY)) {
    // What declares it, not a call of it.
    if (/\bfunction\s+$/.test(code.slice(0, call.index))) continue;
    const open = call.index + call[0].length - 1;
    if (call[1] !== "reportFailure" && SAYS_FAILED.test(lastArgument(code, open))) continue;
    found.add(lineAt(call.index));
  }
  return [...found].sort((a, b) => a - b);
}

/** Whether `name`, after `said:`, is a string's key, or a function `code` names: `notSaved()`. */
function isSaid(name: string, code: string): boolean {
  const called = /^(\w+)\(\)$/.exec(name)?.[1];
  if (called !== undefined) return new RegExp(`\\b${called}\\b`).test(code);
  return isMessageKey(name) || isComponentMessageKey(name);
}

/**
 * What's wrong with each failure `text` drops or only logs, by line: nothing in the comment lines
 * directly above says `silent: <why>` (nobody is told, and why that's right) or `said: <string key>`
 * (the person is told, with that message), or what's said doesn't exist. Where the words are
 * another function's, or its caller's, `said:` names it: `notSaved()`. More than one is separated
 * by commas; anything after a space is a note.
 */
function unexplained(text: string): readonly string[] {
  const lines = text.split("\n");
  const code = codeOnly(text);
  return quietLines(text).flatMap((at) => {
    for (let above = at - 1; lines[above]?.trim().startsWith("//"); above--) {
      const line = lines[above] ?? "";
      if (/\/\/ silent: \S/.test(line)) return [];
      const said = /\/\/ said: ([^\s,]+(?:, [^\s,]+)*)/.exec(line)?.[1];
      if (said === undefined) continue;
      const wrong = said.split(", ").filter((name) => !isSaid(name, code));
      return wrong.map((name) => `${at + 1}: no string or function “${name}”`);
    }
    return [`${at + 1}: add // silent: <why> or // said: <string key>`];
  });
}

/** The renderer's own sources, as text: not its tests, stories or test helpers. */
const SOURCES = import.meta.glob<string>(
  ["./**/*.{ts,tsx}", "!./**/*.test.{ts,tsx}", "!./**/*.stories.tsx", "!./**/*test-helper*"],
  { query: "?raw", import: "default", eager: true },
);

// Biome's grit rules match code, not comments, so this is a test (#1971).
describe("a failure that's dropped or only logged says who hears of it (#1971, #3138)", () => {
  const flagged = (...lines: string[]) =>
    unexplained(lines.join("\n")).map((each) => Number.parseInt(each, 10));

  it("finds a silent catch with no reason above it, and passes one with", () => {
    expect(
      flagged(
        "a().catch(() => undefined);",
        "// silent: nothing to undo.",
        "b().catch(() => undefined);",
        "// silent: the log itself.",
        "// A note after the reason.",
        "c().catch(() => {});",
        "// Something else.",
        "d().catch(() => {  });",
        "void f().catch(() => null);",
        "return g().catch(() => null);",
        "return h().catch(() => fallback);",
      ),
    ).toEqual([1, 8, 9, 10]);
  });

  it("finds a silent catch in each way of writing one", () => {
    for (const handler of [
      "(_error) => undefined",
      "(error: unknown) => {}",
      "error => null",
      "async () => {}",
      "() => false",
      "() => []",
      '() => ""',
      "() => ''",
      "() => { return null; }",
      "() => { return }",
      "() => { return {}; }",
      "(): string | null => null",
      "async (error): Promise<void> => {}",
      "() => ({})",
      "() => { /* nothing */ }",
    ]) {
      expect(flagged(`a().catch(${handler});`), handler).toEqual([1]);
    }
    expect(flagged("a()", "  .catch(", "    () =>", "      undefined,", "  );")).toEqual([2]);
    expect(flagged("a()", "  // silent: tried again.", "  .catch(() => null);")).toEqual([]);
    expect(flagged('a().catch(() => "as it was");')).toEqual([]);
    expect(flagged("a().catch(() => { return fallback; });")).toEqual([]);
  });

  it("finds each call that only logs", () => {
    expect(
      flagged(
        'e().catch((error: unknown) => reportFailure("e", error));',
        "// silent: nobody waits for it.",
        'f().catch((error: unknown) => reportFailure("f", error));',
        'void callMain(() => g(), { context: "g" });',
        'const h = await callMain<string>(() => h(), { context: "h" });',
        'const i = useLoaded([i], () => i(), { context: "i" });',
        'void callMain(() => j(), { context: "j", failed: undefined });',
      ),
    ).toEqual([1, 4, 5, 6, 7]);
  });

  it("passes a call given what to say, and isn't misled by its work, a string or a comment", () => {
    expect(
      flagged(
        'void callMain(() => a(), { context: "a", failed: t("action.failed") });',
        'void callMain(() => a(), { context: "a", failed });',
        "await callMain(",
        "  async () => {",
        "    const failed = b(1, 2);",
        "  },",
        '  { context: "failed)" }, // failed',
        ");",
        "export function reportFailure(context: string) {}",
        "/** Calls `reportFailure(…)`. */",
      ),
    ).toEqual([3]);
  });

  it("wants a string that exists, or a function the file names", () => {
    const report = 'reportFailure("a", error);';
    expect(flagged("// said: action.failed", report)).toEqual([]);
    expect(flagged("// said: colour.addFull, action.failed as it was", report)).toEqual([]);
    expect(flagged("// said: action.gone", report)).toEqual([2]);
    expect(flagged("// said: action.failed, action.gone", report)).toEqual([2]);
    expect(flagged("notSaved();", "// said: notSaved()", report)).toEqual([]);
    expect(flagged("// said: notSaved()", report)).toEqual([2]);
  });

  it("finds none in the renderer", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    // Enough found to know it still finds them.
    const quiet = Object.values(SOURCES).flatMap(quietLines);
    expect(quiet.length).toBeGreaterThan(60);
    const wrong = Object.entries(SOURCES).flatMap(([file, text]) =>
      unexplained(text).map((each) => `${file}:${each}`),
    );
    expect(wrong).toEqual([]);
  });
});
