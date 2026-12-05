import { describe, expect, expectTypeOf, it } from "vitest";
import { componentReason, english } from "./components.js";
import {
  DISABLED_REASON_KEYS,
  type DisabledReasonText,
  REASONS_WITHOUT_ACTION,
  REFUSAL_KEYS,
  REFUSALS_WITHOUT_ACTION,
  reason,
} from "./reasons.js";

const withoutAction = new Set<string>(REASONS_WITHOUT_ACTION);

/** UR-11's form: why, then what to do, in one sentence, the two parted by a colon. */
const WHY_THEN_DO = /^[^:]+\S: \S.*\.$/;

describe("why a control is off (UR-11, #1773)", () => {
  it("says why, then what to do: one sentence, the two parted by a colon", () => {
    const off = DISABLED_REASON_KEYS.filter((key) => !withoutAction.has(key)).filter(
      (key) => !WHY_THEN_DO.test(english[key]),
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

  it("is made from a listed key only, so every reason shown is held to the form (#1796)", () => {
    expect(reason("editor.undo.none")).toBe("Nothing to undo.");
    expect(reason("publish.destinations.failed.full", { max: 10 })).toBe(
      "10 destinations already: remove one to add another.",
    );
    expect(componentReason("colour.addConfirm.noName")).toBe(english["colour.addConfirm.noName"]);
    expectTypeOf(reason("editor.undo.none")).toEqualTypeOf<DisabledReasonText>();
    // A reason reads as text anywhere, but text is never a reason.
    expectTypeOf<DisabledReasonText>().toExtend<string>();
    expectTypeOf<string>().not.toExtend<DisabledReasonText>();
    // @ts-expect-error: text written out isn't a reason ("Type 'string' is not assignable to type 'DisabledReasonText'").
    const written: DisabledReasonText = "Nothing to undo.";
    expect(written).toBe("Nothing to undo.");
    // @ts-expect-error: a key that isn't one of DISABLED_REASON_KEYS makes no reason.
    expect(reason("editor.undo")).toBeTypeOf("string");
    // @ts-expect-error: the colour field's reason is the components' own, from componentReason.
    expect(reason("colour.addConfirm.noName")).toBeTypeOf("string");
    // @ts-expect-error: a reason's placeholders are given, as t's are.
    expect(reason("publish.destinations.failed.full")).toBeTypeOf("string");
  });
});

describe("why something tried didn't happen (UR-11, #1797)", () => {
  const nothingToDo = new Set<string>(REFUSALS_WITHOUT_ACTION);

  it("says why, then what to do, as a disabled control's reason does", () => {
    const off = REFUSAL_KEYS.filter((key) => !nothingToDo.has(key)).filter(
      (key) => !WHY_THEN_DO.test(english[key]),
    );
    expect(off).toEqual([]);
  });

  it("is the why alone, in one sentence, only where there's nothing to do", () => {
    const off = REFUSALS_WITHOUT_ACTION.filter(
      (key) =>
        english[key].includes(":") || /\. \S/.test(english[key]) || !english[key].endsWith("."),
    );
    expect(off).toEqual([]);
  });

  it("lists each refusal once, and none that's a disabled control's reason too", () => {
    expect(new Set(REFUSAL_KEYS).size).toBe(REFUSAL_KEYS.length);
    const reasons = new Set<string>(DISABLED_REASON_KEYS);
    expect(REFUSAL_KEYS.filter((key) => reasons.has(key))).toEqual([]);
  });
});
