/** How much smaller than its real size Puck shows the canvas iframe (1 when not zoomed). */
export function canvasZoom(element: HTMLElement): number {
  // The iframe element belongs to the editor window, so `instanceof` against this realm fails.
  const frame = element.ownerDocument.defaultView?.frameElement as HTMLElement | null | undefined;
  return frame === null || frame === undefined ? 1 : frameZoom(frame);
}

/** How much smaller than its real size Puck shows `frame`, the canvas iframe (1 when not zoomed). */
export function frameZoom(frame: HTMLElement): number {
  const width = frame.offsetWidth;
  return width > 0 ? frame.getBoundingClientRect().width / width : 1;
}
