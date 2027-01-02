/**
 * How an open dialog, question or menu is found in the page, for what must leave the page behind it
 * alone: the command keys, Undo and Redo, and macOS's menu bar (#3253, #3262). None of these matches
 * one that is closing, still in the page for its animation a moment after its answer (#425 review).
 *
 * On its own, as `@webforge/editor-ui/open-dialogs`, so the E2E tests (`e2e/app/fits.ts`) look for
 * the same without loading React.
 */
const open = (selector: string) => `${selector}:not([data-state="closed"])`;

/**
 * An open dialog, by the mark `DialogContent` puts on itself. Not `role="dialog"`, which Radix gives
 * popovers too, nor `aria-modal`, which nothing sets.
 */
export const OPEN_DIALOG = open('[data-slot="dialog-content"]');

/** Anything open that has the keys: a dialog, a question (`AlertDialogContent`) or a menu. */
// pieces: a list of CSS selectors, which are code
export const OPEN_OVER_PAGE = [
  OPEN_DIALOG,
  open('[role="alertdialog"]'),
  open('[role="menu"]'),
].join(", ");

/** The mark of a dialog that edits the site as it goes: `DialogContent`'s `editsSite`. */
export const EDITS_SITE_ATTRIBUTE = "data-edits-site";
