import {
  BOX_SIDES,
  type BoxSide,
  type BoxSize,
  resolveResponsive,
  responsiveBoxOf,
  type SpacingToken,
} from "@webforge/model";
import {
  BREAKPOINT_PREFIX,
  DEVICE_MEDIA,
  DEVICE_RANGE,
  DEVICES,
  mobileFirstClasses,
  PREFIX_DEVICES,
  rangeClasses,
} from "./responsive-classes.js";
import { responsiveClasses } from "./responsive-value-classes.js";

/** Tailwind spacing units of each token (C4): padding and margin have scales of their own. */
const BOX_UNITS: Readonly<Record<"p" | "m", Readonly<Record<SpacingToken, number>>>> = {
  p: { none: 0, s: 8, m: 16, l: 24, xl: 32 },
  m: { none: 0, s: 4, m: 8, l: 16, xl: 24 },
};

/** How many CSS pixels each token of `property` is, as {@link boxClasses} styles it. */
export function boxTokenPixels(
  property: "padding" | "margin",
): Readonly<Record<SpacingToken, number>> {
  const units = BOX_UNITS[property === "padding" ? "p" : "m"];
  return Object.fromEntries(
    Object.entries(units).map(([token, size]) => [token, size * TAILWIND_UNIT_PX]),
  ) as Record<SpacingToken, number>;
}

/** CSS pixels per Tailwind spacing unit. */
const TAILWIND_UNIT_PX = 4;

/** A box's sides in pairs, with their class names: left and right (`px-`), then top and bottom. */
const BOX_AXES = [
  ["x", ["left", "l"], ["right", "r"]],
  ["y", ["top", "t"], ["bottom", "b"]],
] as const;

/**
 * Every class {@link boxClasses} can give, with the sizes the site's components use for sides left
 * unset. The canvas compiles them all (1.32), so a size dragged to with a spacing handle is styled
 * at once rather than once the canvas's CSS is compiled again; the export compiles only those used.
 */
export const BOX_CLASS_SAFELIST: readonly string[] = (() => {
  const sizes = [...new Set([...Object.values(BOX_UNITS.p), ...Object.values(BOX_UNITS.m), 4])];
  const prefixes = new Set([
    ...BREAKPOINT_PREFIX.map(([, prefix]) => prefix),
    ...Object.values(DEVICE_RANGE),
  ]);
  return [...prefixes].flatMap((prefix) => [
    ...(["p", "m"] as const).flatMap((kind) =>
      ["x", "y", "t", "r", "b", "l"].flatMap((side) =>
        sizes.map((size) => `${prefix}${kind}${side}-${size}`),
      ),
    ),
    // A joined Header's first section (HH-1), which a page's content gets as it changes.
    ...sizes.map((size) => `${prefix}${underHeaderPadding(unitsLength(size))}`),
    `${prefix}pt-(--wf-header-h)`,
  ]);
})();

/**
 * The top padding of the section a Header is joined to (HH-1): its own, `length`, and the Header's
 * height, `--wf-header-h`, which the Header gives the page (an estimate for its layout, then its
 * real height once the page's script runs), so the section's title is never under the menu.
 */
function underHeaderPadding(length: string): string {
  return `pt-[calc(var(--wf-header-h)+${length})]`;
}

/**
 * The joined-Header top padding (HH-1) of each px top padding among `classes` (C4a): what the section
 * a Header is joined to has where `classes` were drawn with no section joined, as the canvas collects
 * them. A top in px has no class in {@link BOX_CLASS_SAFELIST}, so the canvas compiles these with
 * the site's own; a section's device prefixes are the same joined or not.
 */
export function underHeaderPxClasses(classes: Iterable<string>): string[] {
  const found = new Set<string>();
  for (const name of classes) {
    const top = /^((?:[a-z-]+:)*)p[ty]-\[(\d+)px\]$/.exec(name);
    if (top !== null) found.add(`${top[1]}${underHeaderPadding(`${top[2]}px`)}`);
  }
  return [...found];
}

/** Each side's letter in a class, and the pair it belongs to (`x` or `y`). */
const SIDE_CLASS: Readonly<Record<BoxSide, { readonly short: string; readonly axis: string }>> = {
  top: { short: "t", axis: "y" },
  right: { short: "r", axis: "x" },
  bottom: { short: "b", axis: "y" },
  left: { short: "l", axis: "x" },
};

/** The sides each letter after `p` or `m` sets. */
const LETTER_SIDES: Readonly<Record<string, readonly BoxSide[]>> = {
  t: ["top"],
  r: ["right"],
  b: ["bottom"],
  l: ["left"],
  x: ["left", "right"],
  y: ["top", "bottom"],
};

/** `name` as a CSS class selector, each character a class name can't hold as it is escaped. */
function classSelector(name: string): string {
  return `.${name.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`)}`;
}

/**
 * The CSS of each px side among `classes` (C4a), as Tailwind compiles it, for the canvas to show
 * at once while its CSS is compiled again (#1944): a px side's class isn't in
 * {@link BOX_CLASS_SAFELIST}, and once its old size's class is gone the side would have no padding
 * or margin until the compile. Other classes are left out; "" when none is a px side.
 *
 * Laid over the compiled CSS, in its `utilities` layer, it must give each element what the compiled
 * CSS will. A rule written later wins over the compiled ones, so each class's rule is written for
 * each side and each device it applies on, and on a larger device only where the element has no
 * class of that device for the side: in `pt-16 md:pt-[13px] lg:pt-20`, Desktop keeps `lg:pt-20`.
 * Only the mobile-first chain {@link boxClasses} gives a side every device sizes has such classes:
 * a side's device ranges (`max-md:`, `md:max-lg:`, or `md:` for Tablet and Desktop) never overlap.
 * The test is a class name's start, so a range's `max-lg:pt-` is never taken for `lg:pt-`.
 */
export function boxPxRules(classes: Iterable<string>): string {
  const rules: string[] = [];
  for (const name of new Set(classes)) {
    const side =
      /^((?:[a-z-]+:)*)([pm])([trblxy])-\[(\d+(?:\.\d+)?)px\]$/.exec(name) ??
      /^((?:[a-z-]+:)*)(p)(t)-\[calc\(var\(--wf-header-h\)\+(\d+(?:\.\d+)?)px\)\]$/.exec(name);
    const devices = PREFIX_DEVICES.get(side?.[1] ?? "-");
    if (side === null || devices === undefined) continue;
    const [, , kind = "", letter = "", px = ""] = side;
    const property = kind === "p" ? "padding" : "margin";
    const value = name.includes("calc(") ? `calc(var(--wf-header-h) + ${px}px)` : `${px}px`;
    for (const each of LETTER_SIDES[letter] ?? []) {
      const { short, axis } = SIDE_CLASS[each];
      for (const [index, device] of devices.entries()) {
        // The classes of the devices after the prefix's first, up to this one, that set the side.
        const larger = BREAKPOINT_PREFIX.filter(([breakpoint]) =>
          devices.slice(1, index + 1).includes(breakpoint),
        ).flatMap(([, prefix]) =>
          [short, axis].flatMap((letters) => [
            `[class^="${prefix}${kind}${letters}-"]`,
            `[class*=" ${prefix}${kind}${letters}-"]`,
          ]),
        );
        const selector = `${classSelector(name)}${larger.length === 0 ? "" : `:not(${larger.join(", ")})`}`;
        rules.push(
          `  @media ${DEVICE_MEDIA[device]} {`,
          `    ${selector} {`,
          `      ${property}-${each}: ${value};`,
          "    }",
          "  }",
        );
      }
    }
  }
  if (rules.length === 0) return "";
  return [
    "/* The px sides the canvas's CSS has no rule for yet, until it's compiled again (#1944). */",
    "@layer utilities {",
    ...rules,
    "}",
    "",
  ].join("\n");
}

/** `units` Tailwind spacing units as a CSS length. A declaration: the safelist above uses it. */
function unitsLength(units: number): string {
  return `var(--spacing)*${units}`;
}

/**
 * One side's size in a class: its value after `pt-` and the length it is. A size or a default is
 * Tailwind units (`16`); px, typed in Advanced mode, is Tailwind's arbitrary value (`[13px]`, C4a),
 * which the export compiles as it compiles every class its pages use, readable as the rest.
 */
type SideClass = { readonly value: string; readonly length: string };

function sideClass(
  size: BoxSize | undefined,
  units: Readonly<Record<SpacingToken, number>>,
  fallback: number | undefined,
): SideClass | undefined {
  if (typeof size === "number") return { value: `[${size}px]`, length: `${size}px` };
  const count = size === undefined ? fallback : units[size];
  return count === undefined ? undefined : { value: `${count}`, length: unitsLength(count) };
}

/**
 * The classes for a `box` field (1.32): `pl-`, `pr-`, `pt-` and `pb-` (or `m…` for margin), as
 * `px-` or `py-` where the two sides are the same.
 * - `defaults` gives a side left unset its Tailwind units, e.g. `{ top: 16, bottom: 16 }` for
 *   `py-16`. A side set in px gets an arbitrary value, `pt-[13px]` (C4a). A side with no default
 *   gets no class, so it keeps the spacing around it: an element's margin is otherwise its
 *   section's space between elements.
 * - `sides` limits the sides read, e.g. top and bottom for a margin whose sides are `auto`.
 *
 * - `underHeader` adds the Header's height to the top padding, for the section a Header is joined
 *   to (HH-1, {@link underHeaderPadding}).
 *
 * The classes of a value set per device are mobile first, like {@link responsiveClasses}, while
 * every device gives each side a class. Otherwise each device's classes apply on that device only
 * (`max-md:`, `md:max-lg:`, `lg:`), so a side unset on one device needs no class there.
 */
export function boxClasses(
  value: unknown,
  property: "padding" | "margin",
  defaults: Partial<Record<BoxSide, number>> = {},
  sides: readonly BoxSide[] = BOX_SIDES,
  underHeader = false,
): string {
  const kind = property === "padding" ? "p" : "m";
  const units = BOX_UNITS[kind];
  const stored = responsiveBoxOf(value);
  const parts: string[] = [];
  for (const [axis, ...pair] of BOX_AXES) {
    const read = pair.filter(([side]) => sides.includes(side));
    let complete = true;
    const perDevice = DEVICES.map((device) => {
      const box = resolveResponsive(stored, device);
      const sizes = read.map(([side, short]) => {
        const size = sideClass(box[side], units, defaults[side]);
        if (size === undefined) complete = false;
        return [short, size] as const;
      });
      const [first, second] = sizes;
      const plusHeader = underHeader && kind === "p" && axis === "y";
      const classes =
        sizes.length === 2 &&
        first?.[1] !== undefined &&
        first[1].value === second?.[1]?.value &&
        !plusHeader
          ? [`${kind}${axis}-${first[1].value}`]
          : sizes.flatMap(([short, size]) =>
              size === undefined
                ? []
                : [
                    plusHeader && short === "t"
                      ? underHeaderPadding(size.length)
                      : `${kind}${short}-${size.value}`,
                  ],
            );
      return { device, classes, same: classes.join(" ") };
    });
    // Each run of devices with the same classes gets them for those devices only, unless every
    // device gives each side a class.
    parts.push(...(complete ? mobileFirstClasses(perDevice) : rangeClasses(perDevice)));
  }
  return parts.join(" ");
}
