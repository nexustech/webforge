import { EDITS_SITE_ATTRIBUTE, OPEN_OVER_PAGE } from "@webforge/editor-ui/open-dialogs";

/**
 * What can hold text of its own: a dialog, a question or a popover, which Radix gives a dialog's
 * role too. Broader than editor-ui's `OPEN_DIALOG`, which leaves popovers out, as this asks whose
 * text has the focus, not what is over the page (#3253). Not one closing, which keeps the focus a
 * moment after its answer.
 */
const HOLDS_TEXT = ':is([role="dialog"], [role="alertdialog"]):not([data-state="closed"])';

/**
 * The `<input>` types that hold no text: a dialog's undo there is the site's. Every other type is
 * text the person types, `email` and `number` included, whose caret browsers don't report.
 */
const NOT_TEXT: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "range",
  "color",
  "file",
  "button",
  "submit",
  "reset",
  "image",
  "hidden",
]);

/**
 * Whether a key pressed on `target` is a dialog's text's own (#421 review): `target` is a text
 * field (any `<input>` that takes typing, a textarea), a select or editable text in an open dialog,
 * whose undo and redo are its text's. At a dialog's other controls (a slider, a swatch) they are
 * the site's, or nothing's: {@link undoReachesSite}.
 * Duck-typed: a key pressed in the canvas is another window's.
 */
export function isDialogText(target: EventTarget | null): boolean {
  const element = target as {
    closest?: (selector: string) => unknown;
    isContentEditable?: boolean;
    tagName?: string;
    type?: string;
  } | null;
  if (element?.closest?.(HOLDS_TEXT) == null) return false;
  switch (element.tagName) {
    case "INPUT":
      return !NOT_TEXT.has((element.type ?? "text").toLowerCase());
    case "TEXTAREA":
    case "SELECT":
      return true;
    default:
      return element.isContentEditable === true;
  }
}

/**
 * Whether Undo and Redo outside a dialog's text ({@link isDialogText}) reach the site (#3262): not
 * while a dialog, a question or a menu is open over it, as the person is looking at that and may
 * not see the page behind it change. A dialog that edits the site as it goes (Theme Studio, P5) says
 * so (`DialogContent`'s `editsSite`), and then they do. The one on top decides, which is the last in
 * the page: each is added to its end as it opens. A popover or a notice never does.
 */
export function undoReachesSite(doc: Pick<Document, "querySelectorAll">): boolean {
  const top = [...doc.querySelectorAll(OPEN_OVER_PAGE)].at(-1);
  return top === undefined || top.hasAttribute(EDITS_SITE_ATTRIBUTE);
}
