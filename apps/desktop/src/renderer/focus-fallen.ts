/**
 * Puts the focus on the first of `selector` inside `container`, but only if it has fallen: the
 * control that had it was replaced (a card that left a list read again, a Try Again that gave way
 * to the list it read), so it's on nothing, the page, or something that holds `container`, such as
 * the dialog that kept it. Never from a control the person has gone on to meanwhile (#1745, #2666).
 */
export function focusIfFallen(container: Element | null, selector: string): void {
  const active = document.activeElement;
  const fallen =
    active === null ||
    active === document.body ||
    !active.isConnected ||
    (container !== null && active.contains(container));
  if (fallen) container?.querySelector<HTMLElement>(selector)?.focus();
}
