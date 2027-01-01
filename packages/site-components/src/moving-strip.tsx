import { optionsOf, t } from "@webforge/i18n/components";
import type { SiteText } from "@webforge/i18n/site-text";
import { MOVING_STRIP_CLASS } from "@webforge/model";
import type { ReactNode } from "react";
import { PauseButton } from "./pause-button.js";
import type { FieldDef } from "./schema.js";

const STRIP_SPEEDS = ["slow", "medium"] as const;
type StripSpeed = (typeof STRIP_SPEEDS)[number];

const STRIP_DIRECTIONS = ["forwards", "backwards"] as const;

/** Each speed in CSS pixels a second, whatever the strip's length or the window's width. */
const PIXELS_A_SECOND: Readonly<Record<StripSpeed, number>> = { slow: 40, medium: 80 };

/** The settings of anything drawn with {@link MovingStrip}: how fast it goes, and which way. */
export const STRIP_FIELDS = {
  speed: {
    kind: "select",
    label: t("field.stripSpeed"),
    help: t("field.stripSpeed.help"),
    group: "style",
    options: optionsOf("field.stripSpeed.", STRIP_SPEEDS),
  },
  direction: {
    kind: "select",
    label: t("field.stripDirection"),
    help: t("field.stripDirection.help"),
    group: "style",
    options: optionsOf("field.stripDirection.", STRIP_DIRECTIONS),
  },
} as const satisfies Readonly<Record<string, FieldDef>>;

/** What a new strip has of {@link STRIP_FIELDS}. */
export const STRIP_DEFAULTS = { speed: "slow", direction: "forwards" } as const;

/**
 * A strip that runs sideways for good, and the button that stops it (#2093, #1573): a Logos
 * section's *Strip* and Scrolling text. `children` is one element holding what runs, each of its
 * children one thing; a symbol that follows each, and so isn't wanted after the last while it stands
 * still, is a direct child of its thing with `data-wf-strip-symbol`. A component that draws it names
 * the `strip` behaviour in its `behaviours`.
 *
 * It stands still, everything in view on as many lines as that takes, on the canvas, on paper, for a
 * visitor who prefers less motion and without the script. The script makes the copies that leave no
 * gap, on the visitor's page only, so the site's own HTML has each thing once. Its looks in each
 * state are {@link MOVING_STRIP_CLASS}'s rules, by the attributes below.
 */
export function MovingStrip({
  siteText,
  speed,
  direction,
  button,
  least = 1,
  ownDirection = false,
  fromRight = false,
  children,
}: {
  readonly siteText: SiteText;
  readonly speed: StripSpeed;
  readonly direction: (typeof STRIP_DIRECTIONS)[number];
  /** Where its button is: over the strip at the end, or beside it, at the end of a thin band. */
  readonly button: "above" | "beside";
  /** The fewest things that run: with fewer, it stands still. */
  readonly least?: number;
  /** For a strip of words: it's laid out, and goes, the way its own words are read. */
  readonly ownDirection?: boolean;
  /** For one with no words of its own: the site's language is read from right to left. */
  readonly fromRight?: boolean;
  readonly children: ReactNode;
}) {
  const beside = button === "beside";
  const pause = (
    <div
      className={beside ? "shrink-0 pe-4" : "justify-end pb-3"}
      // Its place is kept from the first, so nothing moves down as the script shows it.
      data-wf-strip-button=""
    >
      <PauseButton
        group="strip"
        attribute="data-wf-strip-play"
        stopLabel={siteText("siteText.stopMovement")}
        startLabel={siteText("siteText.startMovement")}
      />
    </div>
  );
  return (
    <div
      className={`group/strip ${MOVING_STRIP_CLASS}${beside ? " flex items-center" : ""}`}
      data-wf-strip=""
      data-speed={PIXELS_A_SECOND[speed]}
      data-direction={direction}
      data-least={least}
      data-from-right={fromRight ? "" : undefined}
    >
      {beside ? null : pause}
      <div
        className={beside ? "min-w-0 flex-1" : undefined}
        data-wf-strip-window=""
        dir={ownDirection ? "auto" : undefined}
      >
        <div>{children}</div>
      </div>
      {beside ? pause : null}
    </div>
  );
}
