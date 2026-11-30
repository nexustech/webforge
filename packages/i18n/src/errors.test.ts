import { describe, expect, it } from "vitest";
import { english } from "./components.js";
import { ERROR_EXCEPTIONS, ERROR_KEY_PATTERN, NEXT_STEP_PATTERN } from "./errors.js";

const keys = Object.keys(english) as (keyof typeof english)[];

describe("what an error says (UI rules §8.1, #1737)", () => {
  it("says what went wrong and what to do next", () => {
    const quiet = keys.filter(
      (key) =>
        ERROR_KEY_PATTERN.test(key) &&
        ERROR_EXCEPTIONS[key] === undefined &&
        !NEXT_STEP_PATTERN.test(english[key]),
    );
    expect(quiet.map((key) => `${key}: ${english[key]}`)).toEqual([]);
  });

  it("finds an error that stops at the failure, and one that says what to do", () => {
    expect(NEXT_STEP_PATTERN.test("The connection didn't work.")).toBe(false);
    expect(
      NEXT_STEP_PATTERN.test("The connection didn't work. Check the host, then try again."),
    ).toBe(true);
    expect(NEXT_STEP_PATTERN.test("Not saved. {appName} will try again.")).toBe(true);
  });

  it("excepts only keys that are there, each with its reason", () => {
    const gone = Object.keys(ERROR_EXCEPTIONS).filter((key) => !(key in english));
    expect(gone).toEqual([]);
    const unexplained = Object.entries(ERROR_EXCEPTIONS).filter(
      ([, reason]) => reason === undefined || reason.trim() === "",
    );
    expect(unexplained).toEqual([]);
    // An exception is for a key the guard would otherwise check.
    const notErrors = Object.keys(ERROR_EXCEPTIONS).filter((key) => !ERROR_KEY_PATTERN.test(key));
    expect(notErrors).toEqual([]);
  });
});
