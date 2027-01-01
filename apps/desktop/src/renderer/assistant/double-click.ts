import type { MouseEvent } from "react";

/**
 * Lets a double-click's second click do nothing, as an `onClickCapture` (#3181): where the
 * assistant's settings open or close between the two, the second lands on a control the person
 * didn't aim at, which acts at once. A key's press isn't a click of either kind.
 */
export function ignoreSecondClick(event: MouseEvent): void {
  if (event.detail < 2) return;
  event.preventDefault();
  event.stopPropagation();
}
