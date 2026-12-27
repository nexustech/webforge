import { textShortfall, useEditorLevel } from "@webforge/editor-ui";
import { type RefObject, useState } from "react";
import { useCommand } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { WORDS_FROM } from "./title-bar-folds.js";
import { type ToolbarMeasure, useFitLevel } from "./toolbar-fit.js";

/** What the title bar tells the save status it holds, and hears of it. */
export type SaveStatusFit = {
  /** Whether there's room for its words; its mark alone otherwise, still named by them. */
  readonly words: boolean;
  /**
   * Told before paint as a save fails, and as one no longer has: "Not saved" is longer than
   * "Saving…", so the bar is fitted again before it's seen.
   */
  readonly onFailed: (failed: boolean) => void;
};

/** The levels of the title bar's measured words, each folding one more. */
const FIT = { all: 0, statusMark: 1, shortCount: 2 } as const;

/**
 * What the words leave the search box over its least, in CSS px. Once it's at its least the bar
 * itself overflows, and `nextFitLevel` lets content run a pixel past its room, which would put
 * Publish that far under the window's own buttons.
 */
const SPARE = 5;

/** The parts of the title bar it's measured by. */
export type TitleBarParts = {
  /** The header itself. */
  readonly bar: RefObject<HTMLElement | null>;
  /** What holds the save status. */
  readonly status: RefObject<HTMLDivElement | null>;
  /** What holds the search box: it takes the room the rest leaves. */
  readonly search: RefObject<HTMLDivElement | null>;
};

/** The title bar's measured words (#2514, #2515): what has room. */
export type TitleBarFit = {
  readonly saveStatus: SaveStatusFit;
  /** Whether Site Check's count is without its tips. */
  readonly shortCount: boolean;
};

/**
 * Fits the title bar's words whose length varies: the save status's fold to its mark first, then
 * Site Check's tips. They show while the search box still has the site's name whole (#2447), or
 * is as wide as it gets. The rest of the bar folds at set widths (`title-bar-folds.ts`).
 */
export function useTitleBarFit(
  { bar, status, search }: TitleBarParts,
  siteName: string,
): TitleBarFit {
  const [failed, onFailed] = useState(false);
  const count = useCommand(COMMAND_IDS.siteCheck)?.status;
  const level = useFitLevel(bar, FIT.shortCount, {
    measure: (header) => measureTitleBar(header, status.current, search.current),
    // Whatever the words' lengths go by: a change starts afresh, in the render it comes with.
    content: JSON.stringify([siteName, useEditorLevel(), count, failed]),
  });
  return {
    saveStatus: { words: level < FIT.statusMark, onFailed },
    shortCount: level >= FIT.shortCount,
  };
}

const widthOf = (element: Element | null | undefined) =>
  element?.getBoundingClientRect().width ?? 0;

/** A length computed in px, or `otherwise` for one that isn't ("none", "auto"). */
function px(length: string, otherwise: number): number {
  const value = Number.parseFloat(length);
  return Number.isNaN(value) ? otherwise : value;
}

/**
 * The room the search box, the save status and Site Check's count share, and what they'd take with
 * the site's name whole. The bar's own width would say nothing: the search box shrinks before the
 * bar overflows, cutting the name. The shared room comes out the same whichever of them is folded,
 * as what one gives up another takes, so a fold can't undo itself.
 */
function measureTitleBar(
  header: HTMLElement,
  status: HTMLElement | null,
  search: HTMLElement | null,
): ToolbarMeasure & { readonly layout: string } {
  const count = header.querySelector(`[data-command="${COMMAND_IDS.siteCheck}"]`);
  const box = search?.querySelector("button") ?? null;
  const style = getComputedStyle(header);
  const paddingRight = px(style.paddingRight, 0);
  const edges = header.getBoundingClientRect();
  const end = edges.right - paddingRight;
  const overflow = Math.max(0, (header.lastElementChild?.getBoundingClientRect().right ?? 0) - end);
  const words = widthOf(status) + widthOf(count);
  return {
    width: words + widthOf(search) - overflow,
    content: words + (box === null ? 0 : wholeNameWidth(box)),
    // Below here the count is always short: what the words needed above it says nothing there.
    layout: String(edges.width - px(style.paddingLeft, 0) - paddingRight >= WORDS_FROM),
  };
}

/** The width `box` would take with the site's name whole: {@link SPARE} over its least, to its most. */
function wholeNameWidth(box: HTMLElement): number {
  const { minWidth, maxWidth } = getComputedStyle(box);
  const whole = widthOf(box) + textShortfall(box);
  const least = px(minWidth, 0);
  return Math.max(
    least === 0 ? 0 : least + SPARE,
    Math.min(whole, px(maxWidth, Number.POSITIVE_INFINITY)),
  );
}
