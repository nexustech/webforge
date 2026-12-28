import { optionsOf, t } from "@webforge/i18n/components";
import { LucideIcon } from "./icons.js";
import { MOST_STARS, ratingOf, ratingText } from "./ratings.js";
import type { FieldDef, RenderContext } from "./schema.js";
import { SmallLine, useMark } from "./typography.js";

/** What one person gives (#1532): no rating, or whole stars. */
const RATINGS = ["none", "1", "2", "3", "4", "5"] as const;

/**
 * What many people's ratings come to (#1599): no rating, or 5 down to 1 in tenths, the commonest
 * first. In tenths because a real average is one, such as 4.7, and halves would have it rounded.
 */
const OVERALL_RATINGS = [
  "none",
  ...Array.from({ length: (MOST_STARS - 1) * 10 + 1 }, (_, down) =>
    String((MOST_STARS * 10 - down) / 10),
  ),
];

/**
 * A testimonial's *Rating*, labelled `label`. Drawn with {@link Stars}. Content, as what someone
 * said is, so Copy Style never gives one person's to another.
 */
export const ratingField = (label: string, help: string) =>
  ({
    kind: "select",
    label,
    help,
    group: "content",
    options: optionsOf("field.rating.", RATINGS),
  }) as const satisfies FieldDef;

/** A section's *Overall rating*, labelled `label`. Drawn with {@link OverallRating}. */
export const overallRatingField = (label: string, help: string) =>
  ({
    kind: "select",
    label,
    help,
    group: "content",
    // The numbers are their own names.
    options: OVERALL_RATINGS.map((value) => ({
      label: value === "none" ? t("field.rating.none") : value,
      value,
    })),
  }) as const satisfies FieldDef;

/**
 * Star `place` of a rating drawn as `shown` stars: filled, half filled or an outline, so each is
 * told by its shape and not its colour alone.
 */
function Star({ shown, place }: { readonly shown: number; readonly place: number }) {
  if (shown !== place - 0.5) {
    return <LucideIcon name="star" className={shown >= place ? "size-5 fill-current" : "size-5"} />;
  }
  return (
    <span className="relative">
      <LucideIcon name="star" className="size-5" />
      <LucideIcon name="star-half" className="absolute inset-0 size-5 fill-current" />
    </span>
  );
}

/** The places of the stars, from the first. */
const PLACES = Array.from({ length: MOST_STARS }, (_, index) => index + 1);

/**
 * A rating as five stars, filled to the nearest half (#1532, #1599), in the colour of a mark where
 * they're drawn (`useMark`). Screen readers hear it once, as "Rated 4.9 out of 5" in the site's
 * language. Nothing for a `value` that isn't a rating. `className` places it.
 */
export function Stars({
  value,
  context,
  className = "",
}: {
  readonly value: unknown;
  readonly context: RenderContext;
  readonly className?: string;
}) {
  const mark = useMark();
  const rating = ratingOf(value);
  if (rating === undefined) return null;
  const shown = Math.round(rating * 2) / 2;
  return (
    // Positioned, so the hidden words can't widen the page (#2973).
    <div className={["relative flex gap-0.5", mark.icon, className].filter(Boolean).join(" ")}>
      <span className="sr-only">
        {context.siteText("siteText.rated", { rating: ratingText(rating, context.language) })}
      </span>
      {PLACES.map((place) => (
        <Star key={place} shown={shown} place={place} />
      ))}
    </div>
  );
}

/**
 * A section's overall rating (#1599), centred: the stars, the number, and a line of the person's
 * own ("from 120 reviews"). Either can be there without the other; nothing with neither.
 */
export function OverallRating({
  value,
  line,
  context,
  className,
}: {
  readonly value: unknown;
  readonly line: string | undefined;
  readonly context: RenderContext;
  readonly className: string;
}) {
  const rating = ratingOf(value);
  if (rating === undefined && (line?.trim() ?? "") === "") return null;
  return (
    <div className={`${className} flex flex-wrap items-center justify-center gap-x-3 gap-y-1`}>
      <Stars value={value} context={context} />
      {rating === undefined ? null : (
        // Screen readers have it with the stars.
        <span className="font-semibold" aria-hidden="true">
          {ratingText(rating, context.language)}
        </span>
      )}
      <SmallLine text={line} />
    </div>
  );
}
