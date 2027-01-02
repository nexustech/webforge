/**
 * How an open dialog, question or menu is found in the page, for what must leave the page behind it
 * alone: the command keys and macOS's menu bar (#3253). None of these matches one that is closing,
 * still in the page for its animation a moment after its answer (#425 review).
 *
 * On its own, as `@webforge/editor-ui/open-dialogs`, so the E2E tests (`e2e/app/fits.ts`) look for
 * the same without loading React.
 */
// pieces: CSS selectors, which are code
const open = (selector: string) => `${selector}:not([data-state="closed"])`;

/**
 * An open dialog, by the mark `DialogContent` puts on itself. Not `role="dialog"`, which Radix gives
 * popovers too, nor `aria-modal`, which nothing sets.
 */
export const OPEN_DIALOG = open('[data-slot="dialog-content"]');

/** An open question (`AlertDialogContent`) or menu. */
export const OPEN_QUESTION_OR_MENU = `${open('[role="alertdialog"]')}, ${open('[role="menu"]')}`;

/** Anything open that has the keys: a dialog, a question or a menu. */
export const OPEN_OVER_PAGE = `${OPEN_DIALOG}, ${OPEN_QUESTION_OR_MENU}`;
