import { toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callMain } from "./call-main.js";
import { setFailureLog } from "./log.js";

afterEach(() => {
  setFailureLog(undefined);
  vi.restoreAllMocks();
});

/** The failure log and the error notices, watched. */
function watch() {
  const log = vi.fn(async () => null);
  setFailureLog(log);
  const shown = vi.spyOn(toast, "error").mockImplementation(() => "");
  return { log, shown };
}

describe("callMain (#1971)", () => {
  it("gives the call's result, and logs and shows nothing", async () => {
    const { log, shown } = watch();
    await expect(callMain(async () => "copied", { context: "publish.copy" })).resolves.toBe(
      "copied",
    );
    expect(log).not.toHaveBeenCalled();
    expect(shown).not.toHaveBeenCalled();
  });

  it("logs a failure by where it was and the error's code, and says what it was given to", async () => {
    const { log, shown } = watch();
    const failure = Object.assign(new Error("x"), { code: "EPERM" });
    await expect(
      callMain(() => Promise.reject(failure), {
        context: "publish.copy",
        failed: "The link couldn't be copied.",
      }),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("publish.copy", "Error EPERM");
    expect(shown).toHaveBeenCalledWith("The link couldn't be copied.");
  });

  it("only logs a failure with nothing to tell, and handles a call that throws at once", async () => {
    const { log, shown } = watch();
    await expect(
      callMain(
        () => {
          throw new TypeError("no preload");
        },
        { context: "site.recent" },
      ),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("site.recent", "TypeError");
    expect(shown).not.toHaveBeenCalled();
  });

  it("logs no path, address or message the error holds (R12)", async () => {
    const { log } = watch();
    const failure = Object.assign(
      new Error(
        "ENOENT: no such file, open 'C:\\Users\\ana\\Sites\\Bakery' https://rosas.example/",
      ),
      { code: "ENOENT" },
    );
    await callMain(() => Promise.reject(failure), { context: "export.open" });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toBe(JSON.stringify([["export.open", "Error ENOENT"]]));
    expect(logged).not.toMatch(/ana|Bakery|rosas|Users/);
  });
});

/**
 * A failure dropped without a word: `.catch(() => undefined)` or `.catch(() => {})`, or a
 * `void …catch(() => null)` whose value nobody reads.
 */
const SILENT_CATCH =
  /\.catch\(\s*\(\)\s*=>\s*(?:undefined|\{\s*\})\s*\)|^\s*void\b.*\.catch\(\s*\(\)\s*=>\s*null\s*\)/;

/**
 * The silent catches in `text` with no `// silent: <why>` in the comment lines directly above, by
 * line number. Biome's grit rules match code, not comments, so this is a test (#1971).
 */
function unexplainedSilentCatches(text: string): readonly number[] {
  const lines = text.split("\n");
  const found: number[] = [];
  lines.forEach((line, at) => {
    if (!SILENT_CATCH.test(line)) return;
    let above = at - 1;
    let explained = false;
    while (above >= 0 && lines[above]?.trim().startsWith("//")) {
      if (/\/\/ silent: \S/.test(lines[above] ?? "")) explained = true;
      above--;
    }
    if (!explained) found.push(at + 1);
  });
  return found;
}

/** The renderer's own sources, as text: not its tests, stories or test helpers. */
const SOURCES = import.meta.glob<string>(
  ["./**/*.{ts,tsx}", "!./**/*.test.{ts,tsx}", "!./**/*.stories.tsx", "!./**/*test-helper*"],
  { query: "?raw", import: "default", eager: true },
);

describe("a failure dropped without a word says why (#1971)", () => {
  it("finds a silent catch with no reason above it, and passes one with", () => {
    const text = [
      "a().catch(() => undefined);",
      "// silent: nothing to undo.",
      "b().catch(() => undefined);",
      "// A note, then the reason.",
      "// silent: the log itself.",
      "c().catch(() => {});",
      "// Something else.",
      "d().catch(() => {  });",
      "void f().catch(() => null);",
      "return g().catch(() => null);",
      'e().catch((error: unknown) => reportFailure("e", error));',
    ].join("\n");
    expect(unexplainedSilentCatches(text)).toEqual([1, 8, 9]);
  });

  it("finds none in the renderer", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    const unexplained = Object.entries(SOURCES).flatMap(([file, text]) =>
      (text.includes(".catch(") ? unexplainedSilentCatches(text) : []).map(
        (line) => `${file}:${line}`,
      ),
    );
    expect(unexplained).toEqual([]);
  });
});
