import { describe, expect, it } from "vitest";
import { english } from "./components.js";
import { DISABLED_REASON_KEYS, REASONS_WITHOUT_ACTION } from "./reasons.js";

const withoutAction = new Set<string>(REASONS_WITHOUT_ACTION);

describe("why a control is off (UR-11, #1773)", () => {
  it("says why, then what to do: one sentence, the two parted by a colon", () => {
    const off = DISABLED_REASON_KEYS.filter((key) => !withoutAction.has(key)).filter(
      (key) => !/^[^:]+\S: \S.*\.$/.test(english[key]),
    );
    expect(off).toEqual([]);
  });

  it("is the why alone, short, only where there's nothing to wait for or do", () => {
    const off = REASONS_WITHOUT_ACTION.filter(
      (key) =>
        english[key].includes(":") ||
        english[key].split(" ").length > 8 ||
        !english[key].endsWith("."),
    );
    expect(off).toEqual([]);
  });

  it("lists each reason once", () => {
    expect(new Set(DISABLED_REASON_KEYS).size).toBe(DISABLED_REASON_KEYS.length);
  });
});
