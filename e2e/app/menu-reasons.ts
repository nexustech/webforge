import type { Locator } from "@playwright/test";

/**
 * The items of the menu `menu` that are off without saying why (UI rules §3, UR-11, #2251): what
 * each fault is, in words, or none.
 * - Every item that's off (`aria-disabled="true"`, or Radix's `data-disabled`) is described by its
 *   reason (`aria-description`), which `reasonRow` and the menu items' `unavailable` give it.
 * - Every reason is shown on screen, under its item or under a later item of its run: a run of
 *   items off for the same reason shows it once, under the last (UR-13, `reasonsShown`), never
 *   again under an earlier one. A separator, an item that's on or another reason ends a run.
 *
 * Only `menu`'s own items: a submenu is a menu of its own, opened and walked as one.
 */
export function reasonlessItems(menu: Locator): Promise<string[]> {
  return menu.evaluate((root) => {
    const ROLES = ["menuitem", "menuitemcheckbox", "menuitemradio", "separator"];
    // Its own rows, not those of a menu nested in it.
    const rows = [...root.querySelectorAll("[role]")].filter(
      (each) =>
        ROLES.includes(each.getAttribute("role") ?? "") &&
        each.parentElement?.closest('[role="menu"]') === root,
    );
    const off = (row: Element) =>
      row.getAttribute("aria-disabled") === "true" || row.hasAttribute("data-disabled");
    const shownReason = (row: Element) =>
      row.querySelector('[data-slot="disabled-reason"]')?.textContent ?? undefined;
    const nameOf = (row: Element) => {
      const shown = shownReason(row) ?? "";
      return (row.textContent ?? "").replace(shown, "").trim();
    };
    const faults: string[] = [];
    // The next item of `row`'s run, if any.
    const sameRun = (row: Element, next: Element | undefined) =>
      next !== undefined &&
      next.getAttribute("role") !== "separator" &&
      off(next) &&
      next.getAttribute("aria-description") === row.getAttribute("aria-description");
    rows.forEach((row, index) => {
      if (row.getAttribute("role") === "separator" || !off(row)) return;
      const why = row.getAttribute("aria-description");
      if (why === null || why.trim() === "") {
        faults.push(`"${nameOf(row)}" is off and doesn't say why`);
        return;
      }
      // Once, under the last of its run.
      if (shownReason(row) === why && sameRun(row, rows[index + 1])) {
        faults.push(
          `"${nameOf(row)}" shows the reason the next item of its run shows again: ${why}`,
        );
        return;
      }
      // Under it, or under a later item of its run.
      for (const [at, next] of rows.slice(index).entries()) {
        if (at > 0 && !sameRun(row, next)) break;
        if (shownReason(next) === why) return;
      }
      faults.push(`"${nameOf(row)}" is off for a reason no item of its run shows: ${why}`);
    });
    return faults;
  });
}
