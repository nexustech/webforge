import { describe, expect, expectTypeOf, it } from "vitest";
import { componentReason, english } from "./components.js";
import {
  DISABLED_REASON_KEYS,
  type DisabledReasonText,
  pluralReason,
  pluralRefusal,
  REASONS_WITHOUT_ACTION,
  REFUSAL_KEYS,
  REFUSALS_WITHOUT_ACTION,
  type RefusalText,
  reason,
  refusal,
} from "./reasons.js";
import { plural, t } from "./translate.js";

/** UR-11's form: why, then what to do, in one sentence, the two parted by a colon. */
const WHY_THEN_DO = /^[^:]+\S: \S.*\.$/;

type Key = keyof typeof english;

/** The keys of `keys`, but for those of `whyAlone`, whose text isn't "why: what to do." */
function notWhyThenDo(keys: readonly Key[], whyAlone: readonly Key[]): Key[] {
  const alone = new Set<Key>(whyAlone);
  return keys.filter((key) => !alone.has(key) && !WHY_THEN_DO.test(english[key]));
}

/** The keys whose text isn't the why alone: a colon, no full stop at the end, or `tooLong`. */
function notWhyAlone(keys: readonly Key[], tooLong: (text: string) => boolean): Key[] {
  return keys.filter(
    (key) => english[key].includes(":") || !english[key].endsWith(".") || tooLong(english[key]),
  );
}

describe("why a control is off (UR-11, #1773)", () => {
  it("says why, then what to do: one sentence, the two parted by a colon", () => {
    expect(notWhyThenDo(DISABLED_REASON_KEYS, REASONS_WITHOUT_ACTION)).toEqual([]);
  });

  it("is the why alone, short, only where there's nothing to wait for or do", () => {
    expect(notWhyAlone(REASONS_WITHOUT_ACTION, (text) => text.split(" ").length > 8)).toEqual([]);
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

describe("why a control is off, for a count (#1754)", () => {
  it("picks the reason's form for the count, as plural() does", () => {
    expect(pluralReason("form.held.tooLong", 1, { label: "Initial" })).toBe(
      "“Initial” is too long: shorten it to 1 character or fewer.",
    );
    expect(pluralReason("form.held.tooLong", 40, { label: "Name" })).toBe(
      "“Name” is too long: shorten it to 40 characters or fewer.",
    );
    expectTypeOf(
      pluralReason("form.held.tooLong", 2, { label: "" }),
    ).toEqualTypeOf<DisabledReasonText>();
    // @ts-expect-error: a plural whose forms aren't listed reasons makes no reason.
    expect(pluralReason("ui.picker.match", 2)).toBeTypeOf("string");
  });
});

describe("why something tried didn't happen (UR-11, #1797)", () => {
  it("says why, then what to do, as a disabled control's reason does", () => {
    expect(notWhyThenDo(REFUSAL_KEYS, REFUSALS_WITHOUT_ACTION)).toEqual([]);
  });

  it("is the why alone, in one sentence, only where there's nothing to do", () => {
    // One sentence: no full stop with more after it.
    expect(notWhyAlone(REFUSALS_WITHOUT_ACTION, (text) => /\. \S/.test(text))).toEqual([]);
  });

  it("lists each refusal once, and none that's a disabled control's reason too", () => {
    expect(new Set(REFUSAL_KEYS).size).toBe(REFUSAL_KEYS.length);
    const reasons = new Set<string>(DISABLED_REASON_KEYS);
    expect(REFUSAL_KEYS.filter((key) => reasons.has(key))).toEqual([]);
  });
});

describe("a refusal is made from a listed key only (#2033)", () => {
  it("reads as t and plural make it", () => {
    expect(refusal("site.clipboard.nothing")).toBe(t("site.clipboard.nothing"));
    expect(refusal("bulk.first", { item: "Hours" })).toBe(t("bulk.first", { item: "Hours" }));
    expect(refusal("look.same.page", { item: "Button" })).toBe(
      "Every Button on this page has this look already.",
    );
    expect(pluralRefusal("siteCheck.exportBlocked", 1)).toBe(plural("siteCheck.exportBlocked", 1));
    expect(pluralRefusal("siteCheck.exportBlocked", 2)).toBe(
      "2 things must be fixed before exporting: fix them in Site Check, then export.",
    );
  });

  it("is a RefusalText, which no other text is, and which isn't a reason", () => {
    expectTypeOf(refusal("site.clipboard.nothing")).toEqualTypeOf<RefusalText>();
    expectTypeOf(pluralRefusal("siteCheck.publishBlocked", 3)).toEqualTypeOf<RefusalText>();
    expectTypeOf<RefusalText>().toExtend<string>();
    expectTypeOf<string>().not.toExtend<RefusalText>();
    expectTypeOf<RefusalText>().not.toExtend<DisabledReasonText>();
    expectTypeOf<DisabledReasonText>().not.toExtend<RefusalText>();
    // @ts-expect-error: text written out isn't a refusal ("Type 'string' is not assignable to type 'RefusalText'").
    const written: RefusalText = "Nothing copied yet: copy a section or element first.";
    expect(written).toBeTypeOf("string");
    // @ts-expect-error: a key that isn't one of REFUSAL_KEYS makes no refusal (an error's, here).
    expect(refusal("site.clipboard.newerFormat")).toBeTypeOf("string");
    // @ts-expect-error: a disabled control's reason is made with reason(), not refusal().
    expect(refusal("editor.undo.none")).toBeTypeOf("string");
    // @ts-expect-error: a refusal's placeholders are given, as t's are.
    expect(refusal("bulk.first")).toBeTypeOf("string");
    // @ts-expect-error: a plural whose forms aren't listed refusals makes no refusal.
    expect(pluralRefusal("ui.picker.match", 2)).toBeTypeOf("string");
    // @ts-expect-error: a plural's forms are refusals only through pluralRefusal, never whole.
    expect(refusal("siteCheck.exportBlocked")).toBeTypeOf("string");
  });
});
