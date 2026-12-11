import type { Page } from "@playwright/test";
import { notTitleCase } from "@webforge/test-utils";
import { editor } from "./editor.js";
import { hoverUntilShown } from "./hover.js";
import { RIGHT_PANELS } from "./selectors.js";
import { expect, test } from "./test.js";

// Command palette and Add panel favourites (1.34, F-ED-26, UX-10, UX-11): Ctrl/Cmd+P finds
// commands, pages to go to and things to add; an Add from it is one undo step; the person's
// favourite sections lead the Add panel, after a restart too.

/** The test's window: the fixture's (test.ts), or the relaunched app's after a restart. */
let page: Page;

test.beforeEach(({ page: window }) => {
  page = window;
});

const canvas = () => editor(page).canvas;
const left = () => editor(page).left;
const palette = () => page.getByRole("dialog", { name: "Commands" });
const steps = () => editor(page).undoSteps;
const groups = () =>
  left()
    .getByRole("list")
    .filter({ has: page.getByRole("button") });

test.describe("command palette", () => {
  test("adds a section from the keyboard, as one undo step", async () => {
    await page.keyboard.press("ControlOrMeta+p");
    await page.getByRole("combobox").pressSequentially("add hero");
    await expect(palette().getByRole("option", { name: "Add Hero" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Enter");

    await expect(palette()).toBeHidden();
    await expect(canvas().locator(".site-hero")).toHaveCount(1);
    await left().getByRole("tab", { name: "Undo History" }).click();
    await expect(steps().first()).toHaveText("Added Hero");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(canvas().locator(".site-hero")).toHaveCount(0);
  });

  test("goes to a page by its name, and still opens with Ctrl/Cmd+K", async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").pressSequentially("page not found");
    await palette().getByRole("option", { name: "Page not found" }).click();

    await expect(canvas().locator("h1")).toHaveText("Sorry, this page doesn't exist");
  });

  test("names every command in Title Case, as the menus do (T5, #1457)", async () => {
    // With nothing typed, it lists every command the app registered, so a new one is checked too.
    await page.keyboard.press("ControlOrMeta+p");
    const commands = palette().getByRole("group", { name: "Commands" }).getByRole("option");
    await expect(commands.first()).toBeVisible();
    const names = await commands.evaluateAll((options) =>
      options.map((option) => {
        // Its name only: not its keys, nor why it's off (#1010), which is a sentence.
        const name = option.cloneNode(true) as HTMLElement;
        for (const part of name.querySelectorAll(
          "[data-slot='command-shortcut'], [aria-hidden='true']",
        )) {
          part.remove();
        }
        return (name.textContent ?? "").trim();
      }),
    );

    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name) => notTitleCase(name) !== undefined)).toEqual([]);
  });
});

test.describe("section previews", () => {
  test("show a section in the site's theme colours and font (UX-10)", async () => {
    const preview = page.locator('[data-slot="hover-card-content"] > div');
    // Off onto the right panels, which have no section previews.
    await hoverUntilShown(
      left().getByRole("button", { name: "Hero", exact: true }),
      preview,
      page.getByRole("region", { name: RIGHT_PANELS }),
    );
    // The canvas shows the page in the site's theme: the preview has the same colours.
    const pageColours = await canvas()
      .locator("body")
      .evaluate((body) => {
        const style = getComputedStyle(body);
        return [style.backgroundColor, style.color];
      });
    expect(pageColours[0]).not.toBe("rgba(0, 0, 0, 0)");
    await expect
      .poll(() =>
        preview.evaluate((host) => {
          const shown = host.shadowRoot?.querySelector(".wf-preview");
          if (shown == null) return [];
          const style = getComputedStyle(shown);
          return [style.backgroundColor, style.color];
        }),
      )
      .toEqual(pageColours);
    // Scaled to a third (#1175), with no space left below the section.
    const heights = await preview.evaluate((host) => [
      host.getBoundingClientRect().height,
      (host.shadowRoot?.querySelector(".wf-preview")?.getBoundingClientRect().height ??
        0) as number,
    ]);
    expect(Math.abs((heights[0] ?? 0) - Math.min(heights[1] ?? 0, 240))).toBeLessThan(1);
    // The site's font: the editor's own is the system's, so only the preview loads Inter.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].some(
            (face) => face.family.replaceAll('"', "") === "Inter" && face.status === "loaded",
          );
        }),
      )
      .toBe(true);
  });
});

test.describe("the Contact buttons' preview", () => {
  test("draws them at their own size, as they float on a site, not a third of it (#1725)", async () => {
    const preview = page.locator('[data-slot="hover-card-content"] > div');
    await hoverUntilShown(
      left().getByRole("button", { name: "Contact buttons", exact: true }),
      preview,
      page.getByRole("region", { name: RIGHT_PANELS }),
    );
    // Each button as drawn: at a third of its size it was about 16 px.
    await expect
      .poll(() =>
        preview.evaluate((host) => {
          const buttons = [...(host.shadowRoot?.querySelectorAll(".site-contact-button") ?? [])];
          if (buttons.length === 0) return "not drawn yet";
          const smallest = Math.min(...buttons.map((each) => each.getBoundingClientRect().height));
          return smallest >= 32 ? "own size" : `${smallest} px tall`;
        }),
      )
      .toBe("own size");
  });
});

test.describe("every section's preview", () => {
  test("is at least 120 px tall and shows what the section holds, and no card is empty (#1175)", async () => {
    const preview = page.locator('[data-slot="hover-card-content"] > div');
    const away = page.getByRole("region", { name: RIGHT_PANELS });
    const rows = left().getByRole("list", { name: "All sections" }).getByRole("button");
    // Each row's label, its own text: the drag handle inside it has labels of its own.
    const names = await rows.evaluateAll((buttons) =>
      buttons.map((button) =>
        [...button.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? "")
          .join("")
          .trim(),
      ),
    );
    expect(names.length).toBeGreaterThan(20);
    const sizes: Record<string, number> = {};
    for (const name of names) {
      const row = left()
        .getByRole("list", { name: "All sections" })
        .getByRole("button", { name, exact: true });
      // A Section with nothing in it yet has no card at all, rather than an empty one
      // (`section-preview.test.tsx`): nothing to wait for here.
      if (name === "Section") continue;
      await hoverUntilShown(row, preview, away);
      // Drawn, with the section's own words or pictures in it.
      await expect
        .poll(() =>
          preview.evaluate(
            (host) => host.shadowRoot?.querySelector(".wf-preview")?.innerHTML ?? "",
          ),
        )
        .not.toBe("");
      sizes[name] = await preview.evaluate((host) => host.getBoundingClientRect().height);
      // Closed before the next, so its card is never taken for the next one's.
      await away.hover({ position: { x: 20, y: 40 } });
      await expect(preview).toHaveCount(0);
    }
    const short = Object.entries(sizes).filter(([, height]) => height < 119.5);
    expect(short).toEqual([]);
  });
});

test("keeps the person's favourite sections first, after a restart", async ({ relaunch }) => {
  await left().getByRole("button", { name: "FAQ", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to Favourites" }).click();
  await expect(groups().first()).toHaveAccessibleName("Favourites");

  // Started again on the same user data (test.ts), its window's canvas waited for.
  page = (await relaunch()).page;
  await expect(groups().first()).toHaveAccessibleName("Favourites");
  // By name: the button also holds the canvas's drag handle, with its own label.
  await expect(groups().first().getByRole("button")).toHaveAccessibleName("FAQ");
});
