import { WithTooltip } from "@webforge/editor-ui";
import { type ReactNode, useId } from "react";

/** A tag's look: filled, so it reads as "on", not as one more button in the bar. */
const TAG = "shrink-0 items-center rounded-sm bg-accent text-xs text-accent-foreground";

/** A button inside a tag: the tag's text colour, and a hover that stays on its fill. */
export const TAG_BUTTON = "text-accent-foreground hover:bg-accent-foreground/10";

/**
 * Each width a tag can widen from, with its classes written out in full, as Tailwind finds them in
 * the source: the wide form's, then the folded form's.
 */
const FROM = {
  1280: ["@min-[1280px]/title-bar:flex", "@min-[1280px]/title-bar:hidden"],
  1440: ["@min-[1440px]/title-bar:flex", "@min-[1440px]/title-bar:hidden"],
} as const;

/** Props of {@link TitleBarTag}. */
export type TitleBarTagProps = {
  /** The title bar's width from which the wide form shows; below it, the folded form. */
  readonly wideFrom: keyof typeof FROM;
  /** What being on means: the tooltip on either form, and the description of its buttons. */
  readonly description: string;
  /** The wide form's content, given the description's id for its buttons. */
  readonly wide: (describedBy: string) => ReactNode;
  /** The wide form's own classes: its height and padding. */
  readonly wideClassName?: string;
  /**
   * The folded form: an icon button, given the description's id, with the description as its
   * `tooltip`, so a menu's trigger can hold it too. Without one, nothing shows folded.
   */
  readonly folded?: ((describedBy: string) => ReactNode) | undefined;
};

/**
 * A mark in the title bar that something is on (#1438, #1749): the phone preview, Advanced mode.
 * It never wraps. In a wide title bar it shows its words; in a narrower one it folds to its icon,
 * in a button named by the words, as a tag still. Either form has the tooltip that says what being
 * on means, and its buttons are described by it, so a screen reader hears it there.
 *
 * The caller says what a screen reader hears as it turns on or off, in a status around it or
 * beside it.
 */
export function TitleBarTag({
  wideFrom,
  description,
  wide,
  wideClassName = "",
  folded,
}: TitleBarTagProps) {
  const id = useId();
  const [wideShown, foldedHidden] = FROM[wideFrom];
  return (
    <>
      <span id={id} hidden>
        {description}
      </span>
      <WithTooltip tooltip={description}>
        <div className={`${TAG} hidden whitespace-nowrap ${wideClassName} ${wideShown}`}>
          {wide(id)}
        </div>
      </WithTooltip>
      {folded === undefined ? null : (
        <div className={`${TAG} flex ${foldedHidden}`}>{folded(id)}</div>
      )}
    </>
  );
}
