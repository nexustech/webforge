import type { Locator, Page } from "@playwright/test";
import { selectSection } from "./canvas-click.js";
import { editor } from "./editor.js";
import { LEFT_PANELS, RIGHT_PANELS } from "./selectors.js";
import { expect, test } from "./test.js";

// The keyboard's focus, one way (UI rules §8.4, #1734): every control reached by keyboard shows the
// same 2 px outline in the ring colour, in Dark and Light. The first five lost it before #1734:
// Find's results, the panel dividers, the canvas's width handles, a tab's panel and the command
// box's field. The others are a sample of the controls moved onto the one style.

/**
 * Gives `target` the focus as the keyboard does: a key pressed first makes the browser show the
 * focus of what is focused next (`:focus-visible`), as Tab would.
 */
async function keyboardFocus(page: Page, target: Locator): Promise<void> {
  await page.keyboard.press("Shift");
  await target.focus();
}

/** How `target` shows the focus now: its outline, and whether that is in the ring colour. */
function focusShown(target: Locator) {
  return target.evaluate((element) => {
    const style = getComputedStyle(element);
    const probe = document.createElement("span");
    probe.style.color = "var(--ring)";
    document.body.append(probe);
    const ring = getComputedStyle(probe).color;
    probe.remove();
    return {
      focusVisible: element.matches(":focus-visible"),
      outline: `${style.outlineStyle} ${style.outlineWidth}`,
      ringColour: style.outlineColor === ring,
    };
  });
}

/** The one focus style (`focus-ring`). */
const SHOWN = { focusVisible: true, outline: "solid 2px", ringColour: true };

for (const theme of ["dark", "light"] as const) {
  test.describe(() => {
    test.use({ launch: { theme } });

    test(`shows the focus one way where it was lost, and on the controls moved to it, in ${theme} (#1734)`, async ({
      page,
    }) => {
      // The app launched on the starter page, in its theme.
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const right = page.getByRole("region", { name: RIGHT_PANELS });

      // A panel divider.
      const divider = page.getByRole("separator", { name: "Resize the left panels" });
      await keyboardFocus(page, divider);
      expect(await focusShown(divider)).toEqual(SHOWN);

      // A tab's panel: the right column's open tab.
      const panel = right.getByRole("tabpanel").first();
      await keyboardFocus(page, panel);
      expect(await focusShown(panel)).toEqual(SHOWN);

      // A button, here the canvas toolbar's View.
      const view = page
        .getByRole("toolbar", { name: "Canvas" })
        .getByRole("button", { name: "View", exact: true });
      await keyboardFocus(page, view);
      expect(await focusShown(view)).toEqual(SHOWN);

      // A Layers row, drawn inside it, as the list would clip it.
      const left = page.getByRole("region", { name: LEFT_PANELS });
      await left.getByRole("tab", { name: "Layers" }).click();
      const row = left.getByRole("tree", { name: "Layers" }).getByRole("treeitem").first();
      await keyboardFocus(page, row);
      expect(await focusShown(row)).toEqual(SHOWN);
      expect(await row.evaluate((element) => getComputedStyle(element).outlineOffset)).toBe("-2px");
      // Its bar's buttons too, at the foot of the pane: the inside outline wins over the Button's.
      const expand = left.getByRole("button", { name: "Expand all" });
      await keyboardFocus(page, expand);
      expect(await focusShown(expand)).toEqual(SHOWN);
      expect(await expand.evaluate((element) => getComputedStyle(element).outlineOffset)).toBe(
        "-2px",
      );

      // An Edit panel field, with the Heading selected.
      await left
        .getByRole("tree", { name: "Layers" })
        .getByRole("treeitem", { name: /^Heading/ })
        .click();
      const field = right.getByRole("textbox").first();
      await keyboardFocus(page, field);
      expect(await focusShown(field)).toEqual(SHOWN);

      // Find's results.
      await page.keyboard.press("ControlOrMeta+f");
      const drawer = page.getByRole("region", { name: "Bottom panel" });
      await drawer.getByRole("searchbox", { name: "Find" }).fill("Welcome");
      const result = drawer.getByRole("button", { name: /Welcome to our business/ }).first();
      await keyboardFocus(page, result);
      expect(await focusShown(result)).toEqual(SHOWN);

      // A spacing grip on the canvas, a keyboard control since #1830: the canvas's own rule, its
      // outline with a white edge inside, which keeps 3:1 on any site.
      await selectSection(page);
      const grip = editor(page).canvas.locator(
        '.wf-grip[data-property="padding"][data-side="top"]',
      );
      await keyboardFocus(page, grip);
      expect(
        await grip.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            focusVisible: element.matches(":focus-visible"),
            outline: style.outlineStyle,
            drawn: Number.parseFloat(style.outlineWidth) > 0,
            edge: style.boxShadow.includes("255, 255, 255"),
          };
        }),
      ).toEqual({ focusVisible: true, outline: "solid", drawn: true, edge: true });

      // The canvas's width handles, beside a device narrower than the canvas.
      await page
        .getByRole("toolbar", { name: "Canvas" })
        .getByRole("radio", { name: "Mobile" })
        .click();
      const handle = page.getByRole("separator", { name: "Canvas width, left edge" });
      await keyboardFocus(page, handle);
      expect(await focusShown(handle)).toEqual(SHOWN);

      // The command box's field, opened from the keyboard.
      await page.keyboard.press("ControlOrMeta+k");
      const box = page.getByRole("dialog").getByRole("combobox");
      await expect(box).toBeFocused();
      expect(await focusShown(box)).toEqual(SHOWN);
    });
  });
}

/**
 * The controls in a scrolling list or panel whose focus outline, drawn outside them, the list would
 * cut by more than half (#1734): each one's accessible name or text, with the edge and how far
 * from it the control is (under 1 px of the outline's 2). Such a control takes `focus-ring-inset`
 * instead. Only the list's own ends count, not an edge it scrolls past. Dividers are left out: they
 * run the length of their panel, so their ends meet its edges.
 */
function clippedOutlines(page: Page) {
  return page.evaluate(() => {
    const cut: string[] = [];
    const outside = document.querySelectorAll<HTMLElement>(
      '[class*="focus-visible:focus-ring"]:not([class*="focus-ring-inset"]):not([role="separator"])',
    );
    for (const element of outside) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      for (let around = element.parentElement; around !== null; around = around.parentElement) {
        const style = getComputedStyle(around);
        if (!/auto|scroll/.test(`${style.overflowX} ${style.overflowY}`)) continue;
        const clip = around.getBoundingClientRect();
        const left = clip.left + around.clientLeft;
        const top = clip.top + around.clientTop;
        const edges = [
          // [edge, the gap to it, the control's size across it, whether the list can scroll past it]
          ["left", box.left - left, box.width, around.scrollLeft > 0],
          [
            "right",
            left + around.clientWidth - box.right,
            box.width,
            around.scrollLeft + around.clientWidth < around.scrollWidth - 1,
          ],
          ["top", box.top - top, box.height, around.scrollTop > 0],
          [
            "bottom",
            top + around.clientHeight - box.bottom,
            box.height,
            around.scrollTop + around.clientHeight < around.scrollHeight - 1,
          ],
        ] as const;
        // Only the list's own ends: a row the list scrolls past is cut by the scrolling, and comes
        // into view when it takes the focus (#1734).
        const cutAt = edges
          .filter(([, gap, size, scrolls]) => !scrolls && gap < 1 && gap > -size)
          .map(([edge, gap]) => `${edge} ${gap.toFixed(1)}`);
        if (cutAt.length > 0) {
          const name = element.getAttribute("aria-label") ?? element.textContent ?? "";
          cut.push(
            `${element.tagName.toLowerCase()} "${name.trim().slice(0, 30)}": ${cutAt.join(", ")}`,
          );
        }
        break;
      }
    }
    return cut;
  });
}

test.describe(() => {
  test.use({ launch: { theme: "dark" } });

  test("draws no focus outline where a list or a panel around it would cut it (#1734)", async ({
    page,
  }) => {
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const left = page.getByRole("region", { name: LEFT_PANELS });
    // The Add panel's lists, the Edit panel with the Heading selected, Layers, Pages and Undo History.
    expect(await clippedOutlines(page)).toEqual([]);
    await left.getByRole("tab", { name: "Layers" }).click();
    await left
      .getByRole("tree", { name: "Layers" })
      .getByRole("treeitem", { name: /^Heading/ })
      .click();
    expect(await clippedOutlines(page)).toEqual([]);
    for (const tab of ["Pages", "Undo History", "Media"]) {
      const each = left.getByRole("tab", { name: tab, exact: true });
      if ((await each.count()) === 0) continue;
      await each.click();
      expect(await clippedOutlines(page), tab).toEqual([]);
    }
  });
});
