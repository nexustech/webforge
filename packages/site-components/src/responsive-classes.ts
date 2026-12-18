import {
  type Breakpoint,
  isResponsiveValue,
  type Responsive,
  resolveResponsive,
} from "@webforge/model";

// The classes of a value set per device (F-ED-4), written once (#1999): the devices, the variants
// that pick them out, and the two ways a value's classes are given them.

/** The devices, smallest first. */
export const DEVICES: readonly Breakpoint[] = ["mobile", "tablet", "desktop"];

/** Where each device's classes start, mobile first: Tablet from `md`, Desktop from `lg`. */
export const BREAKPOINT_PREFIX: readonly (readonly [Breakpoint, string])[] = [
  ["mobile", ""],
  ["tablet", "md:"],
  ["desktop", "lg:"],
];

/** The variant for a run of devices, smallest first: `max-md:` for Mobile alone, and so on. */
export const DEVICE_RANGE: Readonly<Record<string, string>> = {
  mobile: "max-md:",
  tablet: "md:max-lg:",
  desktop: "lg:",
  "mobile tablet": "max-lg:",
  "tablet desktop": "md:",
  "mobile tablet desktop": "",
};

/**
 * Where Tailwind's `md:` and `lg:` start ({@link BREAKPOINT_PREFIX}), as its compiled CSS has them:
 * the themes' phone width, then a desktop's.
 */
const BREAKPOINT_START: Readonly<Record<Exclude<Breakpoint, "mobile">, string>> = {
  tablet: "48rem",
  desktop: "64rem",
};

/** Each device's own widths, as a media query: the canvas shows one device at a time. */
export const DEVICE_MEDIA: Readonly<Record<Breakpoint, string>> = {
  mobile: `(width < ${BREAKPOINT_START.tablet})`,
  tablet: `(width >= ${BREAKPOINT_START.tablet}) and (width < ${BREAKPOINT_START.desktop})`,
  desktop: `(width >= ${BREAKPOINT_START.desktop})`,
};

/** The devices each variant of {@link DEVICE_RANGE} applies on, smallest first. */
export const PREFIX_DEVICES: ReadonlyMap<string, readonly Breakpoint[]> = new Map(
  Object.entries(DEVICE_RANGE).map(([run, prefix]) => [prefix, run.split(" ") as Breakpoint[]]),
);

/** The mobile-first variant of each device ({@link BREAKPOINT_PREFIX}). */
const PREFIX_OF = new Map(BREAKPOINT_PREFIX);

/**
 * A device's classes for a value: the class names, and `same`, which a neighbouring device's is
 * compared with to tell whether the two give the same classes.
 */
export type DeviceClasses = {
  readonly device: Breakpoint;
  readonly classes: readonly string[];
  readonly same: string;
};

/**
 * Each device's classes mobile first, smallest device first in `devices`: Mobile's as they are, then
 * each larger device's with its variant (`md:`, `lg:`) where they differ from the device before.
 * Every device must give each class it sets a class of its own, so a larger one can undo it.
 * Its callers do (#2196): a value set per device always has a Desktop value (`responsiveSchema`),
 * and no value of a responsive field drawn this way gives a device no classes while another has
 * some. `responsive-classes.callers.test.ts` checks that for every component's own fields, and
 * that the fields components share (Appearance's, a hover's) draw through {@link rangeClasses}
 * only, never this, each checked at one element that has it. A box's sides rely on `boxClasses`
 * instead, which calls this only when every device gives every side a class. It checks for empty
 * class lists, not that a larger device's classes undo every property a smaller one's set.
 */
export function mobileFirstClasses(devices: readonly DeviceClasses[]): string[] {
  const parts: string[] = [];
  let previous: string | undefined;
  for (const { device, classes, same } of devices) {
    if (same !== previous) {
      const prefix = PREFIX_OF.get(device) ?? "";
      parts.push(...classes.map((name) => `${prefix}${name}`));
    }
    previous = same;
  }
  return parts;
}

/**
 * Each device's classes on its own widths only, smallest device first in `devices`: each run of
 * neighbouring devices that give the same classes gets them once, with the run's variant
 * ({@link DEVICE_RANGE}), so a device that gives none has none.
 */
export function rangeClasses(devices: readonly DeviceClasses[]): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const [index, { classes, same }] of devices.entries()) {
    if (devices[index + 1]?.same === same) continue;
    const run = devices.slice(start, index + 1).map(({ device }) => device);
    const range = DEVICE_RANGE[run.join(" ")] ?? "";
    parts.push(...classes.map((name) => `${range}${name}`));
    start = index + 1;
  }
  return parts;
}

/**
 * The classes for a value that may differ per device (F-ED-4), mobile first: the Mobile value's
 * classes as they are, then Tablet's with `md:` and Desktop's with `lg:` where they differ from the
 * device before. A plain value gives its classes alone. `classesFor` maps one value to its
 * classes, e.g. a padding token to `py-16`; it must give every value classes of its own
 * (`space-y-0` for none, not nothing), so a larger device can undo a smaller one's.
 */
export function responsiveClasses<T>(
  value: Responsive<T>,
  classesFor: (value: T) => string,
): string {
  if (!isResponsiveValue(value)) {
    return classesFor(value);
  }
  return mobileFirstClasses(
    DEVICES.map((device) => {
      const classes = classesFor(resolveResponsive(value, device));
      return { device, classes: classes.split(/\s+/).filter((name) => name !== ""), same: classes };
    }),
  ).join(" ");
}
