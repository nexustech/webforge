import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { acceptsFieldValue, type FieldValueShape, ICON_NAMES_TAKEN } from "./field-values.js";
import { isIconName } from "./icons.js";

const field = (type: string, name: string): FieldValueShape => {
  const found = siteLibrary.components[type]?.fields[name];
  if (found === undefined) throw new Error(`${type} has no field ${name}`);
  return found;
};

const one = { responsive: false } as const;

describe("acceptsFieldValue (#667)", () => {
  it("takes a slider's own steps only: a Section's gap none isn't one of Columns'", () => {
    expect(acceptsFieldValue(field("Section", "gap"), "none", one)).toBe(true);
    expect(acceptsFieldValue(field("Columns", "gap"), "none", one)).toBe(false);
    expect(acceptsFieldValue(field("Columns", "gap"), "large", one)).toBe(true);
  });

  it("takes one device's value, or with responsive the value per device too", () => {
    const gap = field("Columns", "gap");
    const perDevice = { $responsive: { desktop: "large", mobile: "small" } };
    expect(acceptsFieldValue(gap, perDevice, one)).toBe(false);
    expect(acceptsFieldValue(gap, perDevice, { responsive: true })).toBe(true);
    expect(acceptsFieldValue(gap, { $responsive: { desktop: "none" } }, { responsive: true })).toBe(
      false,
    );
  });

  it("takes a select's options, a toggle's booleans and a colour's options or theme colours", () => {
    expect(acceptsFieldValue({ kind: "select", options: [{ value: "a" }] }, "a", one)).toBe(true);
    expect(acceptsFieldValue({ kind: "select", options: [{ value: "a" }] }, "b", one)).toBe(false);
    expect(acceptsFieldValue({ kind: "toggle" }, true, one)).toBe(true);
    expect(acceptsFieldValue({ kind: "toggle" }, "true", one)).toBe(false);
    const color = { kind: "color", options: [{ value: "default" }] } as const;
    expect(acceptsFieldValue(color, "default", one)).toBe(true);
    expect(acceptsFieldValue(color, "primary", one)).toBe(true);
    expect(acceptsFieldValue(color, "#ff0000", one)).toBe(false);
  });

  it("takes a number for a box side only: C4's one exception, px typed in Advanced mode (C4a)", () => {
    const padding = field("Section", "padding");
    expect(acceptsFieldValue(padding, { top: 13, bottom: "m" }, one)).toBe(true);
    expect(acceptsFieldValue(padding, { top: 401 }, one)).toBe(false);
    expect(acceptsFieldValue(padding, { top: 1.5 }, one)).toBe(false);
    // Every other design token kind still takes its choices only, never a free number.
    expect(acceptsFieldValue(field("Columns", "gap"), 13, one)).toBe(false);
    expect(acceptsFieldValue({ kind: "spacing", options: [{ value: "m" }] }, 13, one)).toBe(false);
    expect(acceptsFieldValue({ kind: "select", options: [{ value: "a" }] }, 13, one)).toBe(false);
    expect(acceptsFieldValue({ kind: "color", options: [{ value: "default" }] }, 13, one)).toBe(
      false,
    );
    expect(acceptsFieldValue({ kind: "toggle" }, 1, one)).toBe(false);
  });

  it("takes none for an image or an icon, to take it away, and for nothing else", () => {
    expect(acceptsFieldValue({ kind: "media" }, undefined, one)).toBe(true);
    expect(acceptsFieldValue({ kind: "icon" }, undefined, one)).toBe(true);
    expect(acceptsFieldValue({ kind: "text" }, undefined, one)).toBe(false);
    expect(acceptsFieldValue({ kind: "box" }, undefined, one)).toBe(false);
  });

  it("takes one of the icons by its name, or one Lucide renamed, and no other name (#1251)", () => {
    const icon = { kind: "icon" } as const;
    expect(acceptsFieldValue(icon, "phone", one)).toBe(true);
    expect(acceptsFieldValue(icon, "triangle-alert", one)).toBe(true);
    expect(acceptsFieldValue(icon, "", one)).toBe(true);
    expect(acceptsFieldValue(icon, "history-of-art", one)).toBe(false);
    expect(acceptsFieldValue(icon, "Phone", one)).toBe(false);
    // Each name it takes draws: the names are the icon set's.
    expect(ICON_NAMES_TAKEN.every((name) => isIconName(name))).toBe(true);
  });

  it("takes Custom Code as text, which only the person writes in the editor", () => {
    expect(acceptsFieldValue({ kind: "code" }, "<b>Hi</b>", one)).toBe(true);
    expect(acceptsFieldValue({ kind: "code" }, 1, one)).toBe(false);
  });

  it("takes a box of spacing tokens per side, not any object", () => {
    expect(acceptsFieldValue({ kind: "box" }, { top: "m", left: "none" }, one)).toBe(true);
    expect(acceptsFieldValue({ kind: "box" }, { top: "huge" }, one)).toBe(false);
    expect(acceptsFieldValue({ kind: "box" }, "m", one)).toBe(false);
  });
});
