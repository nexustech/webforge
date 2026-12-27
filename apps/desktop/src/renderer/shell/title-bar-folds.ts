import type { EditorLevel } from "@webforge/editor-ui";

// What gives way as the title bar narrows, first to last (UI rules §1, H1; #2475): one list, so a
// control added to the bar takes its place in it and nothing unfolds at the same width as something
// else the bar has no room for.
//
// Each width is the bar's ROOM: its container, the header, less its padding, so it's what's between
// the window's own controls (137 px of them on Windows at 100%, macOS's traffic lights on the
// left). One number then serves every system and text size, as long as Linux has room by it: its
// type is the widest. They were measured with every optional control showing and Site Check at "99 to
// fix · 99 tips", and `e2e/app/dialog-fit`'s "1440-bar" round checks the bar on each side of every
// one, and prints what's spare there.
//
// Two rows aren't here, as their words' length varies: the save status's words, then Site Check's
// tips, are measured (`TitleBar.tsx`). They fold before everything below where they don't fit, and
// the tips always below `WORDS_FROM`.
//
// Written out in full: Tailwind finds its classes in the source as they are.

/** One thing that folds: the room it unfolds from, and its two forms' classes. */
export type TitleBarFold = {
  /** The bar's room, in CSS px, from which it's shown whole. */
  readonly from: number;
  /** The classes of its whole form: hidden with less room. */
  readonly whole: string;
  /** The classes of the form it folds to: hidden with that room. */
  readonly folded: string;
};

/** One thing that folds away altogether: what it does is in a menu. */
type Unfolding = Omit<TitleBarFold, "folded">;

/** The phone preview's cue: its words and Stop, to its icon (#1438). Longer beside "Advanced". */
const PHONE_CUE = {
  simple: {
    from: 1299,
    whole: "hidden @min-[1299px]/title-bar:flex",
    folded: "flex @min-[1299px]/title-bar:hidden",
  },
  advanced: {
    from: 1374,
    whole: "hidden @min-[1374px]/title-bar:flex",
    folded: "flex @min-[1374px]/title-bar:hidden",
  },
} as const satisfies Record<EditorLevel, TitleBarFold>;

/** "Advanced" to its icon (#1749): in Simple mode there's no mark. */
const ADVANCED_MARK = {
  from: 1208,
  whole: "hidden @min-[1208px]/title-bar:flex",
  folded: "flex @min-[1208px]/title-bar:hidden",
} as const satisfies TitleBarFold;

/**
 * The menus' titles into one Menu button (#1166). The window the app opens at first, 1280 px wide,
 * has them with room to spare: 1139 px on Windows.
 */
const MENUS = {
  from: 1105,
  whole: "hidden @min-[1105px]/title-bar:flex",
  folded: "@min-[1105px]/title-bar:hidden",
} as const satisfies TitleBarFold;

/** Preview's and Export's words to their icons; Site Check's tips go with them at the latest. */
const WORDS = {
  from: 1040,
  whole: "hidden @min-[1040px]/title-bar:inline",
  folded: "@min-[1040px]/title-bar:hidden",
  /** Their button, wider than an icon's with its words. */
  button: "@min-[1040px]/title-bar:w-auto @min-[1040px]/title-bar:px-2.5",
} as const satisfies TitleBarFold & { readonly button: string };

/**
 * New and Open, into the Menu's File, where they always are (#1195). In Advanced mode they go
 * before the menus do, whose room its mark takes.
 */
const NEW_AND_OPEN = {
  simple: { from: 818, whole: "hidden @min-[818px]/title-bar:contents" },
  advanced: { from: 1160, whole: "hidden @min-[1160px]/title-bar:contents" },
} as const satisfies Record<EditorLevel, Unfolding>;

/** The three panel buttons, into the Panels menu (#1195). */
const PANEL_BUTTONS = {
  from: 818,
  whole: "hidden @min-[818px]/title-bar:contents",
} as const satisfies Unfolding;

/** Undo's latest steps, into Undo History (#1749). */
const UNDO_STEPS = {
  simple: { from: 720, whole: "hidden @min-[720px]/title-bar:contents" },
  advanced: { from: 760, whole: "hidden @min-[760px]/title-bar:contents" },
} as const satisfies Record<EditorLevel, Unfolding>;

/**
 * The Panels menu itself, while the panel buttons are folded into it: in Advanced mode it goes
 * last of all, its three commands in View.
 */
const PANELS_MENU = {
  simple: { from: 0, whole: "contents @min-[818px]/title-bar:hidden" },
  advanced: {
    from: 725,
    whole: "hidden @min-[725px]/title-bar:contents @min-[818px]/title-bar:hidden",
  },
} as const satisfies Record<EditorLevel, Unfolding>;

/** The room from which Preview and Export have their words, and Site Check may have its tips. */
export const WORDS_FROM = WORDS.from;

/** Each mode's folds, in the order they give way as the bar narrows. */
export const TITLE_BAR_FOLDS = {
  simple: {
    phoneCue: PHONE_CUE.simple,
    menus: MENUS,
    words: WORDS,
    newAndOpen: NEW_AND_OPEN.simple,
    panelButtons: PANEL_BUTTONS,
    undoSteps: UNDO_STEPS.simple,
    panelsMenu: PANELS_MENU.simple,
  },
  advanced: {
    phoneCue: PHONE_CUE.advanced,
    advancedMark: ADVANCED_MARK,
    newAndOpen: NEW_AND_OPEN.advanced,
    menus: MENUS,
    words: WORDS,
    panelButtons: PANEL_BUTTONS,
    undoSteps: UNDO_STEPS.advanced,
    panelsMenu: PANELS_MENU.advanced,
  },
} as const;
