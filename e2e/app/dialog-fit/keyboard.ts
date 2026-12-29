import type { Locator, Page } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import type { FitFault } from "../fits.js";

// Rules 7 and 8 of dialog-fit's rounds (#1650, #1672): Tab and Shift+Tab leave a dialog at its
// ends, and Tab round it never lands on the dialog itself. Split out of dialog-fit.spec.ts (#1984).

/**
 * Focuses `dialog`'s first or last control, as a focus trap counts them: the elements it holds in
 * the tab order, shown and enabled. Marks where the focus went (a list of tabs hands it on to its
 * active tab) with `data-fit-from`, and gives it in words with how many controls there are; none
 * when there's only one (the Commands box), as wrapping to itself is then right.
 */
function focusEnd(dialog: Locator, end: "first" | "last") {
  return dialog.evaluate((element, which) => {
    const tabbable = [
      ...element.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter(
      (each) =>
        each.tabIndex >= 0 &&
        !(each as HTMLButtonElement).disabled &&
        each.getClientRects().length > 0 &&
        each.closest("[inert]") === null,
    );
    if (tabbable.length < 2) return null;
    const chosen = which === "first" ? tabbable[0] : tabbable.at(-1);
    if (chosen === undefined) return null;
    chosen.focus();
    const focused = document.activeElement as HTMLElement | null;
    focused?.setAttribute("data-fit-from", "");
    const label = focused?.getAttribute("aria-label") ?? focused?.textContent ?? "";
    return {
      from: `${focused?.tagName.toLowerCase()} "${label.trim().slice(0, 30)}"`,
      count: tabbable.length,
    };
  }, end);
}

/** Takes off {@link focusEnd}'s mark, and {@link hearThrown}'s. */
function unmark(dialog: Locator): Promise<void> {
  return dialog.evaluate((element) => {
    for (const each of element.querySelectorAll("[data-fit-from]")) {
      each.removeAttribute("data-fit-from");
    }
    element.removeAttribute("data-fit-thrown");
  });
}

/**
 * Marks `dialog` with `data-fit-thrown` whenever the focus goes to the dialog itself, from now on.
 * Heard as it happens, not read after a key: one thrown a moment late was missed on a slow machine,
 * and the next Tab, from the dialog to its first control, read as having come all the way round
 * (#2827).
 */
function hearThrown(dialog: Locator): Promise<void> {
  return dialog.evaluate((element) => {
    element.addEventListener("focusin", (event) => {
      if (event.target === element) element.setAttribute("data-fit-thrown", "");
    });
  });
}

/** Whether {@link hearThrown} has heard the focus go to `dialog` itself. */
const wasThrown = (dialog: Locator): Promise<boolean> =>
  dialog.evaluate((element) => element.hasAttribute("data-fit-thrown"));

/**
 * Rule 7 (#1650): from `dialog`'s first control Shift+Tab, and from its last Tab, moves the focus to
 * another element inside it, where it has more than one. A trap puts it back on the same one; a
 * dialog's focus trap wraps it to the other end.
 */
export async function keyboardFaults(page: Page, dialog: Locator): Promise<FitFault[]> {
  const faults: FitFault[] = [];
  for (const [end, key] of [
    ["first", "Shift+Tab"],
    ["last", "Tab"],
  ] as const) {
    const start = await focusEnd(dialog, end);
    if (start === null) continue;
    await page.keyboard.press(key);
    const after = await dialog.evaluate((element) => {
      const focused = document.activeElement;
      const stuck = focused?.hasAttribute("data-fit-from") === true;
      for (const each of element.querySelectorAll("[data-fit-from]")) {
        each.removeAttribute("data-fit-from");
      }
      return { stuck, inside: focused !== null && element.contains(focused) };
    });
    if (after.stuck || !after.inside) {
      faults.push({
        rule: 7,
        says: `${key} from its ${end} control, ${start.from}, ${after.stuck ? "stayed on it" : "left the dialog"}`,
      });
    }
  }
  return faults;
}

/** How long rule 8 gives a tooltip to open on the control the focus reached: its delay and more. */
const TOOLTIP_OPENS_MS = shortLimit(
  800,
  "a control whose text isn't cut short opens none, and each such control waits this out",
);

/** How long rule 8 gives a dialog's last control to throw the focus, once Tab has come round. */
const THROWN_LATE_MS = 600;

/**
 * The most keys rule 8 presses: a dialog with a long list (the licences) isn't gone all round, as
 * the trap it looks for shows within its first few controls, wherever a tooltip is.
 */
const TAB_ROUND_MOST = 60;

/**
 * Rule 8 (#1672): Tab from `dialog`'s first control goes round every control, back to that one
 * (or {@link TAB_ROUND_MOST} of them), never landing on the dialog itself or leaving it. At a
 * person's pace: where the focus reaches a control with a tooltip, the tooltip opens before the
 * next key, as it does for someone reading it. A node removed from a dialog as the focus moved (a
 * tooltip's description, as its tooltip closed) threw the focus back to the dialog, and Tab went
 * round the top of it for good.
 */
export async function tabRoundFaults(page: Page, dialog: Locator): Promise<FitFault[]> {
  const start = await focusEnd(dialog, "first");
  if (start === null) return [];
  await hearThrown(dialog);
  /** Whether the control the focus was on last had its tooltip open. */
  let tipOpen = false;
  const passed: string[] = [];
  const fault = (says: string): FitFault[] => [
    {
      rule: 8,
      says: `Tab from its first control, ${start.from}, ${says}, past ${passed.join(", ")}`,
    },
  ];
  try {
    // A list of tabs or a group of options is one stop, and a scroll area with nothing to focus
    // in it one more, so the controls and a few are the most it takes to come round.
    const round = start.count + 5;
    const most = Math.min(round, TAB_ROUND_MOST);
    for (let pressed = 1; pressed <= most; pressed++) {
      await page.keyboard.press("Tab");
      const at = await dialog.evaluate((element) => {
        const focused = document.activeElement;
        const label = focused?.getAttribute("aria-label") ?? focused?.textContent ?? "";
        return {
          dialog:
            element.hasAttribute("data-fit-thrown") ||
            focused?.matches('[role="dialog"], [role="alertdialog"]') === true,
          inside: focused !== null && element.contains(focused),
          back: focused?.hasAttribute("data-fit-from") === true,
          name: `${focused?.tagName.toLowerCase()} "${label.trim().slice(0, 30)}"`,
        };
      });
      if (at.dialog) return fault(`went to the dialog itself at key ${pressed}`);
      if (!at.inside) return fault(`left the dialog at key ${pressed}, to ${at.name}`);
      if (at.back) {
        // No next key to show a throw that comes late, so it's waited for: only after a control
        // whose tooltip closed as the focus left it, as each dialog's round would grow by it.
        // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: nothing to wait for: none may come.
        if (tipOpen) await page.waitForTimeout(THROWN_LATE_MS);
        return (await wasThrown(dialog))
          ? fault(`went to the dialog itself after key ${pressed}`)
          : [];
      }
      passed.push(at.name);
      // Its own tooltip open, not the last control's still fading: the one that describes it, or
      // the wrapper it hangs on. Not the trigger's `data-state`, which on a menu's button is the
      // menu's. Off a trigger this holds at once; one that opens only when its text is cut short
      // stays shut, and then this is the wait.
      tipOpen = await page
        .waitForFunction(
          () => {
            const focused = document.activeElement;
            const trigger = focused?.closest("[data-tooltip-trigger]") ?? null;
            if (trigger === null) return "no tooltip";
            const open = [focused, trigger]
              .flatMap((each) => each?.getAttribute("aria-describedby")?.split(" ") ?? [])
              .some((id) => document.getElementById(id)?.role === "tooltip");
            return open && "open";
          },
          undefined,
          { timeout: TOOLTIP_OPENS_MS },
        )
        .then(async (tip) => (await tip.jsonValue()) === "open")
        .catch(() => false);
      // Thrown since the key was read, a timer or a frame later.
      if (await wasThrown(dialog)) return fault(`went to the dialog itself at key ${pressed}`);
    }
    return most < round ? [] : fault(`didn't come back to it in ${most} keys`);
  } finally {
    await unmark(dialog);
  }
}
