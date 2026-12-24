import type { Locator } from "@playwright/test";

/**
 * The items of the menu `menu` that are off without saying why (UI rules §3, UR-11, #2251): what
 * each fault is, in words, or none.
 * - Every item that's off (`aria-disabled="true"`, or Radix's `data-disabled`) is described by its
 *   reason: by `aria-description`, which `reasonRow` and the menu items' `unavailable` give it, or
 *   by its tooltip, which `aria-describedby` names (UR-15's Resets, which show it on hover and
 *   focus): `WithTooltip`'s hidden copy while it's closed, the tooltip itself while it's open. What
 *   it names must hold a `DisabledReason`: any other description, or tooltip, isn't a reason.
 * - Every run of items off for one reason, described by `aria-description`, shows it on screen
 *   once, under the last (UR-13, `reasonsShown`); a lone item is a run of one. A separator, an item
 *   that's on, another reason or a tooltip's ends a run. A run at fault is one fault, naming its
 *   items. An item whose tooltip says why shows its own reason.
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
    // Its runs: items in a row off for one reason (UR-13), each reported once (anti-pattern 20).
    const runs: { readonly why: string; readonly items: Element[] }[] = [];
    let run: { readonly why: string; readonly items: Element[] } | undefined;
    // The reason `aria-describedby` names, in its tooltip or the hidden copy of it (UR-15).
    const tooltipReason = (row: Element) =>
      (row.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .map((id) => (id === "" ? null : document.getElementById(id)))
        .map((each) => each?.querySelector('[data-slot="disabled-reason"]')?.textContent ?? "")
        .join(" ")
        .trim();
    for (const row of rows) {
      const why = row.getAttribute("aria-description") ?? "";
      if (row.getAttribute("role") === "separator" || !off(row) || why.trim() === "") {
        run = undefined;
        if (row.getAttribute("role") !== "separator" && off(row) && tooltipReason(row) === "") {
          faults.push(`"${nameOf(row)}" is off and doesn't say why`);
        }
      } else if (run?.why === why) {
        run.items.push(row);
      } else {
        run = { why, items: [row] };
        runs.push(run);
      }
    }
    const names = (items: readonly Element[]) =>
      items.map((each) => `"${nameOf(each)}"`).join(", ");
    for (const { why, items } of runs) {
      const showing = items.filter((each) => shownReason(each) === why);
      // Once, under the last.
      if (showing.length === 1 && showing[0] === items.at(-1)) continue;
      faults.push(
        showing.length === 0
          ? `${names(items)}: off, the reason shown under none of them: ${why}`
          : `${names(items)}: off, the reason shown under ${names(showing)}, not once under the last: ${why}`,
      );
    }
    return faults;
  });
}
