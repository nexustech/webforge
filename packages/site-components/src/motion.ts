import { componentReason, optionsOf, t } from "@webforge/i18n/components";
import {
  type Breakpoint,
  isResponsiveValue,
  type Responsive,
  resolveResponsive,
  type ThemeAnimations,
  TILTED_CLASS,
} from "@webforge/model";
import { APPEARANCE_GROUP, perDevice } from "./appearance.js";
import type { BehaviourName } from "./behaviours/index.js";
import { colorClass } from "./color-class.js";
import { onAnyDevice } from "./hidden-fields.js";
import { DEVICES } from "./responsive-classes.js";
import type { FieldDef } from "./schema.js";

/** How a section or element moves in as visitors scroll to it (F-DS-5); `none` doesn't. */
const ENTRANCES = ["none", "fade", "slideUp", "slideLeft", "slideRight", "zoom"] as const;
type Entrance = (typeof ENTRANCES)[number];

/** How long it waits before it moves in, shortest first (the slider's steps). */
const DELAYS = ["none", "short", "medium", "long"] as const;
type Delay = (typeof DELAYS)[number];

/**
 * The entrance fields (F-DS-5), the same on every section (defineSection's frame) and on each
 * element that stands on its own in a section (Heading, Text, Image, Button, Icon, List, Columns).
 * Its classes and attribute come from {@link entranceClasses} and {@link entranceAttributes}, and
 * the `animate` behaviour plays it (see `behaviours/animate.js`).
 */
export const ENTRANCE_FIELDS = {
  entrance: {
    kind: "select",
    label: t("field.entrance"),
    help: t("field.entrance.help"),
    group: "style",
    options: optionsOf("field.entrance.", ENTRANCES),
  },
  entranceDelay: {
    kind: "slider",
    label: t("field.entranceDelay"),
    group: "style",
    steps: optionsOf("field.entranceDelay.", DELAYS),
  },
} as const satisfies Readonly<Record<string, FieldDef>>;

/**
 * What a section's entrance is set to when it follows the theme's Animations (5.44, MO-1): what an
 * unset one shows, as a select shows its first option. Only a section has it: an element doesn't
 * follow the theme.
 */
const SAME_AS_THEME = "theme";

/**
 * A section's entrance fields (5.44, MO-1): an element's, with **Same as theme** first, which an
 * unset section follows. **None** then means it stays still, whatever the theme says.
 */
export const SECTION_ENTRANCE_FIELDS = {
  entrance: {
    ...ENTRANCE_FIELDS.entrance,
    help: t("field.entrance.sectionHelp"),
    options: [
      { label: t("field.entrance.theme"), value: SAME_AS_THEME },
      ...ENTRANCE_FIELDS.entrance.options,
    ],
  },
  entranceDelay: ENTRANCE_FIELDS.entranceDelay,
} as const satisfies Readonly<Record<string, FieldDef>>;

/** The names of {@link ENTRANCE_FIELDS}, which a component using them mustn't declare itself. */
export const ENTRANCE_FIELD_NAMES = Object.keys(ENTRANCE_FIELDS) as readonly (
  | "entrance"
  | "entranceDelay"
)[];

/** The entrance fields' values among a component's, as its render or the document has them. */
type EntranceValues = {
  readonly entrance?: unknown;
  readonly entranceDelay?: unknown;
  readonly [field: string]: unknown;
};

/** An entrance that moves: every one but `none`. */
type Moving = Exclude<Entrance, "none">;

const entranceOf = (values: EntranceValues): Moving | undefined =>
  ENTRANCES.find((each): each is Moving => each !== "none" && each === values.entrance);

/** The entrance each of the theme's Animations gives a section that follows it (MO-1). */
const THEME_ENTRANCE: Readonly<Record<ThemeAnimations, Entrance>> = {
  off: "none",
  subtle: "fade",
  lively: "slideUp",
};

/** Whether the theme's Animations move anything: Subtle or Lively, not Off nor absent (5.44). */
export function themeMoves(animations: ThemeAnimations | undefined): boolean {
  return THEME_ENTRANCE[animations ?? "off"] !== "none";
}

/**
 * Whether a component with `fields` follows the theme's Animations where it's a page's own: a
 * section, whose entrance offers **Same as theme** (5.44). An element, the Header and the Footer
 * don't. Layers marks what follows them by this, as the export draws it (5.46).
 */
export function followsThemeAnimations(fields: Readonly<Record<string, FieldDef>>): boolean {
  const entrance = fields.entrance;
  return (
    entrance?.kind === "select" && entrance.options.some((option) => option.value === SAME_AS_THEME)
  );
}

/**
 * A section's entrance values with the entrance it draws (5.44, MO-1): its own, if it moves; none
 * for **None**; otherwise, unset or **Same as theme**, the theme's Animations (none when Off or
 * absent). Its delay is its own either way. A Footer column's section draws no entrance at all.
 */
export function sectionEntrance<V extends EntranceValues>(
  values: V,
  animations: ThemeAnimations | undefined,
): V {
  if (entranceOf(values) !== undefined || values.entrance === "none") return values;
  return { ...values, entrance: THEME_ENTRANCE[animations ?? "off"] };
}

/**
 * How each entrance starts, before it has moved in: drawn only under `motion-safe`, and only while
 * it waits (`wf-waiting`, the site stylesheet's variant for once the `animate` behaviour has marked
 * the page, `<html data-wf-animate>`, and not yet this one, `data-wf-shown`). Without JavaScript,
 * in print, for search engines and for visitors who prefer less motion, it shows as it is.
 */
const HIDDEN = "motion-safe:wf-waiting:";
const ENTRANCE_START: Readonly<Record<Moving, string>> = {
  fade: `${HIDDEN}opacity-0`,
  slideUp: `${HIDDEN}opacity-0 ${HIDDEN}translate-y-8`,
  slideLeft: `${HIDDEN}opacity-0 ${HIDDEN}-translate-x-8`,
  slideRight: `${HIDDEN}opacity-0 ${HIDDEN}translate-x-8`,
  zoom: `${HIDDEN}opacity-0 ${HIDDEN}scale-95`,
};
/**
 * Each delay, only while it moves in (`wf-entering`: shown, and not yet done, see `animate.js`), so
 * later changes to it (the canvas restyling it, a class of its own) don't wait. Kept as
 * `--wf-entrance-delay`, which a Lively theme's cards add to their own (#2153, `theme-css.ts`).
 */
const DELAY_CLASS: Readonly<Record<Delay, string>> = {
  none: "",
  short:
    " motion-safe:wf-entering:[--wf-entrance-delay:150ms] motion-safe:wf-entering:delay-(--wf-entrance-delay)",
  medium:
    " motion-safe:wf-entering:[--wf-entrance-delay:300ms] motion-safe:wf-entering:delay-(--wf-entrance-delay)",
  long: " motion-safe:wf-entering:[--wf-entrance-delay:600ms] motion-safe:wf-entering:delay-(--wf-entrance-delay)",
};

/** The entrance's transition, only while it moves in, so a hover's (2.28) is the only one after. */
const ENTERING = "motion-safe:wf-entering:";

/**
 * An entrance's classes, with a space before them to append to others, or "" for none. It moves
 * only on the way in: while it waits it has no transition, so when the page is marked it goes from
 * as drawn to its start at once, rather than fading out where a fast scroll or a checker sees it.
 */
export function entranceClasses(values: EntranceValues): string {
  const entrance = entranceOf(values);
  if (entrance === undefined) return "";
  const delay = DELAYS.find((each) => each === values.entranceDelay) ?? "none";
  return ` ${ENTERING}transition-[opacity,translate,scale] ${ENTERING}duration-700 ${ENTERING}ease-out ${HIDDEN}transition-none ${ENTRANCE_START[entrance]}${DELAY_CLASS[delay]}`;
}

/** The attribute the `animate` behaviour finds an entrance by: `data-wf-entrance="fade"`. */
export function entranceAttributes(values: EntranceValues): Readonly<Record<string, string>> {
  const entrance = entranceOf(values);
  return entrance === undefined ? {} : { "data-wf-entrance": entrance };
}

/** The behaviours an entrance needs on the exported site: `animate`, or none. */
export function entranceBehaviours(values: EntranceValues): readonly BehaviourName[] {
  return entranceOf(values) === undefined ? [] : ["animate"];
}

/** Whether a component's values have an entrance: Layers marks it as animated (UX-12). */
export function hasEntrance(values: EntranceValues): boolean {
  return entranceOf(values) !== undefined;
}

/**
 * What a button, image, icon or card does under the pointer (F-DS-5, ST-2); `none` nothing. Darken
 * and Underline came with the Appearance group's hover row (2.22); Tilt and Lift and shadow with its
 * transform presets (2.28, ST-7).
 */
const HOVERS = [
  "none",
  "lift",
  "grow",
  "tilt",
  "liftShadow",
  "shadow",
  "darken",
  "underline",
] as const;
type Hover = (typeof HOVERS)[number];

/** How long the hover takes (2.28): Fast is the browser's usual 150 ms, as before. */
const SPEEDS = ["fast", "medium", "slow"] as const;
/** How it moves (2.28): Smooth eases in and out, as before; Springy overshoots a little. */
const EASINGS = ["smooth", "gentle", "springy"] as const;

/** The hover row's place: the Style tab's Appearance group, a value per device (2.28). */
const IN_ROW = { group: "style", optionGroup: APPEARANCE_GROUP, responsive: true } as const;

/**
 * The hover row (F-DS-5, ST-2): *When hovered*, in the Appearance group under its colours and
 * shadow, on the Button, the Image and the Icon (2.22). CSS only, with no script; what moves does
 * so only under `motion-safe`.
 */
const HOVER_FIELD = {
  kind: "select",
  label: t("field.hoverEffect"),
  ...IN_ROW,
  options: optionsOf("field.hoverEffect.", HOVERS),
} as const satisfies FieldDef;

const isHover = (value: unknown): value is Hover => HOVERS.some((each) => each === value);

/** An effect that changes over time, so its speed and easing count: all but None and Underline. */
type Timed = Exclude<Hover, "none" | "underline">;
const takesTime = (value: unknown): value is Timed =>
  value !== "none" && value !== "underline" && isHover(value);

/** Why the speed and easing can't be set: the effect is instant on every device. */
const instant = (values: Readonly<Record<string, unknown>>) =>
  onAnyDevice(values.hover, takesTime)
    ? undefined
    : componentReason("field.hoverTiming.unavailable");

/**
 * The hover's speed and easing (2.28, ST-7), beside its effect: they time what the effect
 * changes, by theme tokens (Tailwind's durations and easings, and the theme's `--ease-spring`).
 */
const TIMING_FIELDS = {
  hoverSpeed: {
    kind: "slider",
    label: t("field.hoverSpeed"),
    ...IN_ROW,
    steps: optionsOf("field.hoverSpeed.", SPEEDS),
    unavailable: instant,
  },
  hoverEasing: {
    kind: "select",
    label: t("field.hoverEasing"),
    ...IN_ROW,
    options: optionsOf("field.hoverEasing.", EASINGS),
    unavailable: instant,
  },
} as const satisfies Readonly<Record<string, FieldDef>>;

/** The hover row's fields, by the names a component keeps them under: its effect, speed, easing. */
export const HOVER_FIELDS = { hover: HOVER_FIELD, ...TIMING_FIELDS } as const;

/**
 * The hover row on an element without text of its own to underline (2.22b): the Image, whose
 * Underline would reach only its caption, and the Icon.
 */
export const PICTURE_HOVER_FIELDS = {
  ...HOVER_FIELDS,
  hover: {
    ...HOVER_FIELD,
    options: HOVER_FIELD.options.filter((option) => option.value !== "underline"),
  },
} as const satisfies Readonly<Record<string, FieldDef>>;

/**
 * The cards' hover row (F-DS-5), set on a section for all its cards (2.7's Features,
 * Testimonials, Team and Pricing), so every card does the same, those added later too.
 */
export const CARD_HOVER_FIELDS = {
  ...HOVER_FIELDS,
  hover: { ...HOVER_FIELD, label: t("field.cardHoverEffect") },
} as const satisfies Readonly<Record<string, FieldDef>>;

/** How an element sits at rest (#1572): upright, or turned a little to one side. */
const TILTS = ["none", "left", "right"] as const;
type Tilt = (typeof TILTS)[number];

/**
 * *Tilt*, in the Appearance group, and {@link HOVER_FIELDS} or {@link PICTURE_HOVER_FIELDS} beside
 * it, whose own Tilt straightens what's already tilted (#1572): on the Image, the Button and the
 * Icon. Its classes are {@link tiltClasses}. Its name is an Appearance field's, which no component
 * of a site's own can have.
 */
export const withTilt = <Fields extends { readonly hover: FieldDef }>(fields: Fields) => ({
  lookTilt: {
    kind: "select",
    label: t("field.look.tilt"),
    help: t("field.look.tilt.help"),
    ...IN_ROW,
    options: optionsOf("field.look.tilt.", TILTS),
  } as const satisfies FieldDef,
  ...fields,
  hover: { ...fields.hover, help: t("field.hoverEffect.tiltHelp") },
});

/**
 * Each tilt's classes: the turn, and `wf-tilted`, by which what's turned past a page's edge never
 * makes the page scroll sideways (`theme-css.ts`).
 */
const TILT_CLASS: Readonly<Record<Tilt, string>> = {
  none: "",
  left: `${TILTED_CLASS} -rotate-2`,
  right: `${TILTED_CLASS} rotate-2`,
};

/**
 * What straightens each tilt when hovered: a turn back as far, by `transform`. Never by `rotate`,
 * which would then be in the transition: with a stylesheet that arrives after the page is first
 * drawn, as WebKit can have it, every tilted element would be seen turning into place.
 */
const STRAIGHTEN_CLASS: Readonly<Record<Exclude<Tilt, "none">, string>> = {
  left: "motion-safe:hover:transform-[rotate(2deg)]",
  right: "motion-safe:hover:transform-[rotate(-2deg)]",
};

const tiltOf = (value: unknown): Tilt => TILTS.find((each) => each === value) ?? "none";
const tiltClassOf = (value: unknown): string => TILT_CLASS[tiltOf(value)];

/** An element's *Tilt*, with a space before it to append to others, or "" for none. */
export function tiltClasses(values: HoverValues): string {
  const drawn = perDevice(values.lookTilt, tiltClassOf);
  return drawn === "" ? "" : ` ${drawn}`;
}

/** The shadow a hover adds: its own (`--wf-hover-shadow`), so a theme without shadows keeps it. */
const HOVER_SHADOW = "hover:shadow-(--wf-hover-shadow)!";

/**
 * What each effect does when hovered. The shadow is marked to win, as the Appearance group's shadow
 * is (2.22), so the hover state, written after it, beats it.
 */
const HOVER_CLASS: Readonly<Record<Hover, string>> = {
  none: "",
  lift: "motion-safe:hover:-translate-y-1",
  grow: "motion-safe:hover:scale-105",
  tilt: "motion-safe:hover:rotate-2",
  liftShadow: `motion-safe:hover:-translate-y-1 ${HOVER_SHADOW}`,
  shadow: HOVER_SHADOW,
  darken: "hover:brightness-90",
  underline: "hover:underline",
};

/**
 * What a hover is on: a daisyUI button, which fades its colours by itself; a picture (the Image,
 * the Icon), whose colour when hovered is its own; or a section's card, given the section's values.
 */
type HoverKind = "button" | "picture" | "card";

/** What a hover changes over time: its effect, or a tilt at rest, which it straightens (#1572). */
type Change = Timed | "straighten";

/**
 * Each effect's transition: of what the effect changes and nothing else (#2572), or a late
 * stylesheet, a focus ring and a change of theme would all animate at the hover's speed. Written
 * out whole, never assembled, as Storybook finds the classes by reading this file.
 */
const TRANSITION_CLASS: Readonly<Record<Change, string>> = {
  lift: "motion-safe:transition-[translate]",
  grow: "motion-safe:transition-[scale]",
  tilt: "motion-safe:transition-[rotate]",
  straighten: "motion-safe:transition-[transform]",
  liftShadow: "motion-safe:transition-[translate,box-shadow]",
  shadow: "motion-safe:transition-[box-shadow]",
  darken: "motion-safe:transition-[filter]",
};
/**
 * The same on a picture with a colour when hovered (`lookHoverColor`), which fades with it, and so
 * does an Icon's own colour, which follows it (#2974).
 */
const COLOURED_TRANSITION_CLASS: Readonly<Record<Change, string>> = {
  lift: "motion-safe:transition-[translate,background-color,color]",
  grow: "motion-safe:transition-[scale,background-color,color]",
  tilt: "motion-safe:transition-[rotate,background-color,color]",
  straighten: "motion-safe:transition-[transform,background-color,color]",
  liftShadow: "motion-safe:transition-[translate,box-shadow,background-color,color]",
  shadow: "motion-safe:transition-[box-shadow,background-color,color]",
  darken: "motion-safe:transition-[filter,background-color,color]",
};
/**
 * The same on a button, after daisyUI's own fade of its colours (`--wf-button-fade`), which keeps
 * its own speed. The fade has `box-shadow` and `transform` too: of two in one list, the later wins,
 * the hover's.
 */
const BUTTON_TRANSITION_CLASS: Readonly<Record<Change, string>> = {
  lift: "motion-safe:[transition:var(--wf-button-fade),translate_var(--wf-hover-speed)_var(--wf-hover-easing)]",
  grow: "motion-safe:[transition:var(--wf-button-fade),scale_var(--wf-hover-speed)_var(--wf-hover-easing)]",
  tilt: "motion-safe:[transition:var(--wf-button-fade),rotate_var(--wf-hover-speed)_var(--wf-hover-easing)]",
  straighten:
    "motion-safe:[transition:var(--wf-button-fade),transform_var(--wf-hover-speed)_var(--wf-hover-easing)]",
  liftShadow:
    "motion-safe:[transition:var(--wf-button-fade),translate_var(--wf-hover-speed)_var(--wf-hover-easing),box-shadow_var(--wf-hover-speed)_var(--wf-hover-easing)]",
  shadow:
    "motion-safe:[transition:var(--wf-button-fade),box-shadow_var(--wf-hover-speed)_var(--wf-hover-easing)]",
  darken:
    "motion-safe:[transition:var(--wf-button-fade),filter_var(--wf-hover-speed)_var(--wf-hover-easing)]",
};

type SpeedClasses = Readonly<Record<(typeof SPEEDS)[number], string>>;
type EasingClasses = Readonly<Record<(typeof EASINGS)[number], string>>;
/**
 * Each speed's and easing's classes; the first of each adds none, so a hover set before 2.28 draws
 * as it did. Like the transition they time, only under `motion-safe`.
 */
const SPEED_CLASS: SpeedClasses = {
  fast: "",
  medium: " motion-safe:duration-300",
  slow: " motion-safe:duration-500",
};
const EASING_CLASS: EasingClasses = {
  smooth: "",
  gentle: " motion-safe:ease-out",
  springy: " motion-safe:ease-spring",
};
/** A button's, whose fade keeps its own: the first of each is the theme's (`theme-css.ts`). */
const BUTTON_SPEED_CLASS: SpeedClasses = {
  fast: "",
  medium: " motion-safe:[--wf-hover-speed:300ms]",
  slow: " motion-safe:[--wf-hover-speed:500ms]",
};
const BUTTON_EASING_CLASS: EasingClasses = {
  smooth: "",
  gentle: " motion-safe:[--wf-hover-easing:var(--ease-out)]",
  springy: " motion-safe:[--wf-hover-easing:var(--ease-spring)]",
};

/** The hover row's values among a component's, as its render or the document has them. */
type HoverValues = {
  readonly hover?: unknown;
  readonly hoverSpeed?: unknown;
  readonly hoverEasing?: unknown;
  readonly lookHoverColor?: unknown;
  readonly lookTilt?: unknown;
  readonly [field: string]: unknown;
};

/** `value` as it is on `device`, whether it is set per device or not. */
const on = (value: unknown, device: Breakpoint) =>
  isResponsiveValue(value as Responsive<unknown>)
    ? resolveResponsive(value as Responsive<unknown>, device)
    : value;

/** The hover effect on `device`, `none` for no value or an unknown one. */
export function hoverOn(values: HoverValues, device: Breakpoint): Hover {
  const hover = on(values.hover, device);
  return isHover(hover) ? hover : "none";
}

/** Whether the hover adds a shadow on `device`. */
export const hoverAddsShadow = (values: HoverValues, device: Breakpoint): boolean =>
  HOVER_CLASS[hoverOn(values, device)].includes(HOVER_SHADOW);

/** The transition of `change` on `kind`, on `device`, with its speed and easing. */
function transitionOn(
  values: HoverValues,
  kind: HoverKind,
  device: Breakpoint,
  change: Change,
): string {
  const speed = SPEEDS.find((each) => each === on(values.hoverSpeed, device)) ?? "fast";
  const easing = EASINGS.find((each) => each === on(values.hoverEasing, device)) ?? "smooth";
  if (kind === "button") {
    return `${BUTTON_TRANSITION_CLASS[change]}${BUTTON_SPEED_CLASS[speed]}${BUTTON_EASING_CLASS[easing]}`;
  }
  // A card section's colour when hovered is the section's, not its cards'.
  const coloured = kind === "picture" && colorClass("bg", on(values.lookHoverColor, device)) !== "";
  const changes = coloured ? COLOURED_TRANSITION_CLASS : TRANSITION_CLASS;
  return `${changes[change]}${SPEED_CLASS[speed]}${EASING_CLASS[easing]}`;
}

/**
 * The hover row's classes on `device` for a `kind` of element, as if `effect` were its effect
 * there: the effect, and for one that takes time a single transition of what it changes, with its
 * speed and easing. Visitors who prefer less
 * motion see the effect at once, and nothing moves for them: not even the transition a component
 * has of its own (daisyUI's buttons fade their colours).
 */
export function hoverClassesOn(
  values: HoverValues,
  kind: HoverKind,
  device: Breakpoint,
  effect: Hover,
): string {
  if (!takesTime(effect)) return HOVER_CLASS[effect];
  // What's already tilted straightens (#1572), so it never swings through upright to the other side.
  const tilt = effect === "tilt" ? tiltOf(on(values.lookTilt, device)) : "none";
  const [change, hovered] =
    tilt === "none"
      ? [effect, HOVER_CLASS[effect]]
      : (["straighten", STRAIGHTEN_CLASS[tilt]] as const);
  return `${transitionOn(values, kind, device, change)} motion-reduce:transition-none ${hovered}`;
}

/**
 * The hover row's classes for a `kind` of element, with a space before them to append to others, or
 * "" for none: each device's only across its own widths where the row is set per device (F-ED-4).
 */
export function hoverClasses(values: HoverValues, kind: HoverKind): string {
  const byDevice = Object.fromEntries(
    DEVICES.map((device) => [
      device,
      hoverClassesOn(values, kind, device, hoverOn(values, device)),
    ]),
  );
  const drawn = perDevice({ $responsive: byDevice }, (value) =>
    typeof value === "string" ? value : "",
  );
  return drawn === "" ? "" : ` ${drawn}`;
}
