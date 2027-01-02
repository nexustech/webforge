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

/**
 * A menu, one closing too: while the focus is still in it, the command chosen there may not have run
 * (`useMenuDialog` runs it once the menu has gone), and no key may run another before it.
 */
export const MENU = '[role="menu"]';

/** Anything open that has the keys: a dialog, a question (`AlertDialogContent`) or a menu. */
// pieces: a list of CSS selectors, which are code
export const OPEN_OVER_PAGE = [OPEN_DIALOG, open('[role="alertdialog"]'), open(MENU)].join(", ");

/**
 * What can hold text of its own: a dialog, a question or a popover, which Radix gives a dialog's
 * role too. Broader than {@link OPEN_DIALOG}, as it asks whose text has the focus, not what is over
 * the page (#3253).
 */
export const OPEN_HOLDS_TEXT = open(':is([role="dialog"], [role="alertdialog"])');

/** What has the keys pressed in it: as {@link OPEN_HOLDS_TEXT}, and a {@link MENU}. */
export const HAS_KEYS = `${OPEN_HOLDS_TEXT}, ${MENU}`;

/** The mark of a dialog that edits the site as it goes: `DialogContent`'s `editsSite`. */
export const EDITS_SITE_ATTRIBUTE = "data-edits-site";
