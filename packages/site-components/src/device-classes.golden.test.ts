import type { BoxValue } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { perDevice } from "./appearance.js";
import { boxClasses } from "./box-classes.js";
import { responsiveClasses } from "./responsive-value-classes.js";

// The classes a value set per device gives (#1999), over a grid of values: a change to how they're
// built must leave every line as it was.

const DEVICES = ["mobile", "tablet", "desktop"] as const;

/** `choices` set once, then on every combination of devices, each device any one of them or unset. */
function grid<T>(choices: readonly T[]): unknown[] {
  const per: (T | undefined)[] = [undefined, ...choices];
  const values: unknown[] = [...choices];
  for (const mobile of per) {
    for (const tablet of per) {
      for (const desktop of per) {
        const set = { mobile, tablet, desktop };
        const given = Object.fromEntries(
          DEVICES.flatMap((device) => (set[device] === undefined ? [] : [[device, set[device]]])),
        );
        if (Object.keys(given).length > 0) values.push({ $responsive: given });
      }
    }
  }
  return values;
}

const show = (value: unknown) => JSON.stringify(value);

/** One value's classes: a token's, two of them, the same with a second space, and none. */
const CLASSES: Readonly<Record<string, string>> = {
  small: "py-8",
  large: "py-24 gap-8",
  spaced: "py-24  gap-8",
  none: "",
};
const classesOf = (value: unknown) => (typeof value === "string" ? (CLASSES[value] ?? "") : "");

const BOXES: readonly BoxValue[] = [
  {},
  { top: "s" },
  { top: "m", bottom: "m" },
  { left: "l", right: "l", top: "none" },
  { top: 12, bottom: "xl" },
];
const SECTION = { top: 16, right: 4, bottom: 16, left: 4 };

describe("the classes of a value set per device (#1999)", () => {
  it("are as they were", async () => {
    const tokens = grid(Object.keys(CLASSES));
    const boxes = grid(BOXES);
    const lines = [
      "# responsiveClasses",
      ...tokens.map(
        (value) =>
          `${show(value)} → ${responsiveClasses(value as Parameters<typeof responsiveClasses>[0], classesOf)}`,
      ),
      "# perDevice",
      ...tokens.map((value) => `${show(value)} → ${perDevice(value, classesOf)}`),
      "# boxClasses: padding, a section's defaults",
      ...boxes.map((value) => `${show(value)} → ${boxClasses(value, "padding", SECTION)}`),
      "# boxClasses: padding, a section's defaults, under a joined Header",
      ...boxes.map(
        (value) => `${show(value)} → ${boxClasses(value, "padding", SECTION, undefined, true)}`,
      ),
      "# boxClasses: padding, no defaults",
      ...boxes.map((value) => `${show(value)} → ${boxClasses(value, "padding")}`),
      "# boxClasses: margin, no defaults",
      ...boxes.map((value) => `${show(value)} → ${boxClasses(value, "margin")}`),
      "# boxClasses: margin, top and bottom only",
      ...boxes.map(
        (value) => `${show(value)} → ${boxClasses(value, "margin", {}, ["top", "bottom"])}`,
      ),
    ];
    await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("../test/golden/device-classes.txt");
  });
});
