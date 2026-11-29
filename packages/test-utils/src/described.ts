/**
 * What a screen reader reads after `element`'s name: the text of the elements its
 * `aria-describedby` names, joined by a space, then its `aria-description`. Empty with neither.
 * For a disabled or unavailable control's reason (#1010, #1677).
 */
export function describedText(element: Element): string {
  const ids = element.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
  const described = ids
    .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? "")
    .filter((text) => text !== "");
  const description = element.getAttribute("aria-description")?.trim();
  return [...described, ...(description === undefined || description === "" ? [] : [description])]
    .join(" ")
    .trim();
}
