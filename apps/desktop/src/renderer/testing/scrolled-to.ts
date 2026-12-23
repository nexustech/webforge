/**
 * Scrolls `element` to `top` as the person does, and says so at once, as the browser would by its
 * next frame, so nothing a test or a story's play does next can come first (#2663).
 */
export function scrolledTo(element: HTMLElement, top: number): void {
  element.scrollTop = top;
  element.dispatchEvent(new Event("scroll"));
}
