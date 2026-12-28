/**
 * Whether a change to the canvas must wait for the text being typed in, asked just before making
 * it: true while text on the canvas `canvasDocument` gives has the focus, and `holds` says it's
 * text the change would mount again, leaving the person typing into nothing. `again` is then
 * called once that text has lost the focus, to make the change or find it isn't needed.
 */
export function heldByTyping(
  canvasDocument: () => Document | undefined,
  again: () => void,
  holds: (text: HTMLElement) => boolean = () => true,
): () => boolean {
  /** The canvas document whose text holds the change back, if any. */
  let heldBy: Document | null = null;
  return () => {
    const doc = canvasDocument();
    const typing = doc?.activeElement as HTMLElement | null | undefined;
    if (doc?.hasFocus() !== true || typing?.isContentEditable !== true || !holds(typing)) {
      return false;
    }
    if (heldBy !== doc) {
      heldBy = doc;
      // After the focus has moved, which may be into other text.
      const release = () => {
        heldBy = null;
        setTimeout(again, 0);
      };
      doc.addEventListener("focusout", release, { once: true });
    }
    return true;
  };
}
