/**
 * How many px `element`'s text, or text in it cut short with an ellipsis (`truncate`), falls short
 * of showing whole: 0 when it all shows. The text's own element is read, as the one that cuts it
 * hides its overflow: a button round it measures the same either way (#1731, #2514).
 */
export function textShortfall(element: Element): number {
  return Math.max(
    0,
    ...[element, ...element.querySelectorAll(".truncate")].map(
      (each) => each.scrollWidth - each.clientWidth,
    ),
  );
}
