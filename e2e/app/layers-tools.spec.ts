import type { Locator, Page } from "@playwright/test";
import { COMPONENT, componentSelector } from "@webforge/engine/puck-dom";
import { cutOffIn } from "@webforge/test-utils/cut-off";
import { OPEN_WAIT, TRY_WAIT, timeForRun } from "./budget.js";
import { clickOnCanvas, settledFit } from "./canvas-click.js";
import { editor } from "./editor.js";
import { narrowestColumn, openBothColumns, sizeWindow } from "./fits.js";
import { reasonlessItems } from "./menu-reasons.js";
import { chooseFromSubmenu } from "./menus.js";
import { CANVAS_FRAME } from "./selectors.js";
import { settled } from "./settled.js";
import { expect, test } from "./test.js";

// Layers tools and the element menu (1.35, F-ED-26): one right-click menu on the canvas and in
// Layers; while a layer is dragged, the rows it can't go to are marked; a filter and Expand/Collapse
// all.

const STARTER_HEADING = "Welcome to our business";

let page: Page;

// The fixture's window (test.ts), its app launched and closed for each test, the canvas waited for:
// its cover gone before anything is clicked on it (#2340).
test.beforeEach(async ({ page: window }) => {
  page = window;
  // The heading's text is there before the site's styles, so it's checked once the cover has gone.
  await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
});

const canvas = () => editor(page).canvas;
const left = () => editor(page).left;
const tree = () => left().getByRole("tree", { name: "Layers" });
const row = (name: string) => tree().getByRole("treeitem", { name: new RegExp(`^${name}`) });
const menu = () => page.getByRole("menu", { name: "Element actions" });
/** The menu's items, with whether each is on. */
const menuItems = async () =>
  Promise.all(
    (await menu().getByRole("menuitem").all()).map(async (item) => [
      await item.innerText(),
      (await item.getAttribute("aria-disabled")) !== "true",
    ]),
  );

/**
 * How far the pointer at (`x`, `y`) is outside the menu's box, sideways or up and down: negative
 * while it's over the menu (#1771). Where `contextmenu` comes with the press, a menu under the
 * pointer runs the item it's let go over. A menu opened above or below the pointer is clear of it
 * by its 4 px gap; one lifted to the bar, by the same gap beside it.
 */
async function clearOfPointer(x: number, y: number): Promise<number> {
  // Once it keeps still: a lifted menu moves to its side a frame or so after it opens, and a slow
  // runner was read between the two (macOS CI, #1792's record: lifted, but its edge still at the
  // pointer).
  const box = await settled(menu(), "the menu", { at: false });
  return Math.max(box.x - x, x - (box.x + box.width), box.y - y, y - (box.y + box.height));
}

/**
 * Right-clicks `target` on the canvas at `position`, and returns where the click landed in the
 * window, as the app has it (#1771): the canvas's `contextmenu` point, mapped through its frame's
 * box and scale as the canvas maps it (`packages/engine/src/puck/context-menu.ts`). A point worked
 * out from the element's box can be a few pixels from it, where the frame is scaled (macOS CI).
 */
async function rightClickOnCanvas(
  target: Locator,
  position: { x: number; y: number },
): Promise<{ x: number; y: number }> {
  await canvas()
    .locator("html")
    .evaluate((root) =>
      root.ownerDocument.addEventListener(
        "contextmenu",
        (event) => {
          const frame = root.ownerDocument.defaultView?.frameElement as HTMLElement | null;
          const box = frame?.getBoundingClientRect();
          const scale =
            frame !== null && frame !== undefined && frame.offsetWidth > 0 && box !== undefined
              ? box.width / frame.offsetWidth
              : 1;
          const x = (box?.left ?? 0) + event.clientX * scale;
          const y = (box?.top ?? 0) + event.clientY * scale;
          root.setAttribute("data-test-pointer", `${x},${y}`);
        },
        { capture: true, once: true },
      ),
    );
  await clickOnCanvas(target, { button: "right", position });
  const [x = 0, y = 0] = ((await canvas().locator("html").getAttribute("data-test-pointer")) ?? "")
    .split(",")
    .map(Number);
  return { x, y };
}

/** Layers is always shown, under Add and Undo History (ADR 0011). */
async function showLayers(): Promise<void> {
  await expect(row("Section")).toBeVisible();
}

test("opens the same menu on the canvas and in Layers, acting on what was right-clicked", async () => {
  await showLayers();

  await clickOnCanvas(canvas().locator("h1"), { button: "right" });
  await expect(menu()).toBeVisible();
  const onCanvas = await menuItems();
  await page.keyboard.press("Escape");
  await expect(menu()).toHaveCount(0);
  // The right-clicked element was selected first, so the menu acted on it.
  await expect(row("Heading")).toHaveAttribute("aria-selected", "true");

  // From the keyboard in Layers: the same menu, and Esc gives the row its focus back.
  await row("Heading").focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu()).toBeVisible();
  expect(await menuItems()).toEqual(onCanvas);
  await page.keyboard.press("Escape");
  await expect(row("Heading")).toBeFocused();

  await row("Heading").click({ button: "right" });
  await expect(menu()).toBeVisible();
  expect(await menuItems()).toEqual(onCanvas);
  expect(onCanvas.map(([label]) => String(label).split("\n")[0])).toEqual([
    "Rename",
    "Duplicate",
    "Save as Shared Section…",
    "Select Similar",
    "Select Parent",
    "Cut",
    "Copy",
    "Paste",
    "Paste as Linked Copy",
    "Style This Heading…",
    "Copy Style",
    "Paste Style",
    "Apply Look to Every Heading on This Page",
    "Apply Look to Every Heading on the Site",
    "Add Note…",
    "Help for This Element",
    "Delete",
  ]);

  await menu()
    .getByRole("menuitem", { name: /Duplicate/ })
    .click();
  await expect(canvas().locator("h1")).toHaveCount(2);

  // Rename on the canvas asks for the name; Layers shows it.
  await clickOnCanvas(canvas().locator(".site-text"), { button: "right" });
  await menu().getByRole("menuitem", { name: "Rename" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename Text" });
  await dialog.getByRole("textbox").fill("Intro");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(row("Intro")).toBeVisible();
});

test("marks the rows a dragged layer can't go to, before it is dropped", async () => {
  await showLayers();
  const heading = row("Heading");
  const section = row("Section");
  const from = await heading.boundingBox();
  const to = await section.boundingBox();
  if (from === null || to === null) throw new Error("rows not visible");

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });

  // The Section is outside the heading's own list: marked, and not a drop target.
  await expect(section).toHaveAttribute("data-drop", "not-allowed");
  await expect(row("Text")).not.toHaveAttribute("data-drop", "not-allowed");
  await page.mouse.up();

  await expect(section).not.toHaveAttribute("data-drop", "not-allowed");
  await expect(canvas().locator(".site-section h1")).toHaveCount(1);
});

/** Drags Layers row `from` onto `to` (the same row: within it), holding `keys` from the press. */
async function dragRow(from: string, to: string, keys: readonly string[]): Promise<void> {
  const start = await row(from).first().boundingBox();
  const end = await row(to).first().boundingBox();
  if (start === null || end === null) throw new Error("rows not visible");
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height * 0.2);
  await page.mouse.down();
  // Far enough for a drag to start, even within the same row.
  await page.mouse.move(start.x + start.width / 2 + 20, start.y + start.height * 0.2, { steps: 4 });
  await page.mouse.move(end.x + end.width / 2, end.y + end.height * 0.8, { steps: 8 });
  await page.mouse.up();
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

test("Select similar selects every element of the kind on the page, from the menu (1.35)", async () => {
  await showLayers();
  await clickOnCanvas(canvas().locator("h1"), { button: "right" });
  await menu()
    .getByRole("menuitem", { name: /Duplicate/ })
    .click();
  await expect(canvas().locator("h1")).toHaveCount(2);
  await expect(tree().getByRole("treeitem", { selected: true })).toHaveCount(1);

  // The copy is selected; its quick actions sit over the first heading, so the copy is clicked.
  // While the canvas settles after Duplicate, a menu opened at once can close again (on Linux CI
  // it was gone before the click): open it again until Select similar takes the click.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await clickOnCanvas(canvas().locator("h1").last(), { button: "right", timeout: TRY_WAIT });
    await menu().getByRole("menuitem", { name: "Select Similar" }).click({ timeout: TRY_WAIT });
  }).toPass({ timeout: OPEN_WAIT });

  await expect(page.getByRole("status").filter({ hasText: "2 elements selected" })).toBeVisible();
  await expect(tree().getByRole("treeitem", { selected: true })).toHaveCount(2);
});

test("copies a layer dragged with Ctrl/Cmd, and places another linked copy with Shift too (1.35, UX-4)", async ({
  app,
}) => {
  await showLayers();

  await dragRow("Heading", "Text", ["ControlOrMeta"]);
  await expect(canvas().locator("h1")).toHaveCount(2);
  // One step: a single undo takes the copy away.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas().locator("h1")).toHaveCount(1);

  // A linked copy of a shared section, dragged onto itself with Shift too: another linked copy.
  await row("Section").first().click();
  await chooseFromSubmenu(app, page, "Edit", "Shared Section", "Save as Shared Section…");
  const dialog = page.getByRole("dialog", { name: "Save as shared section" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Welcome");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(tree().getByRole("treeitem", { name: /Welcome/ })).toHaveCount(1);

  // Shift held from before the press, which the browser's own drag ignored (#271).
  await dragRow("Linked copy of “Welcome”", "Linked copy of “Welcome”", ["ControlOrMeta", "Shift"]);
  // Another linked copy of Welcome: Layers shows two, and the canvas two sections.
  await expect(tree().getByRole("treeitem", { name: /Welcome/ })).toHaveCount(2);
  await expect(canvas().locator(".site-section")).toHaveCount(2);
});

test("filters Layers and collapses or expands the whole tree", async () => {
  await showLayers();

  await left().getByRole("button", { name: "Collapse all" }).click();
  await expect(row("Section")).toHaveAttribute("aria-expanded", "false");
  await expect(row("Heading")).toHaveCount(0);
  await left().getByRole("button", { name: "Expand all" }).click();
  await expect(row("Heading")).toBeVisible();

  await left().getByRole("searchbox", { name: "Filter layers" }).fill("text");
  await expect(tree().getByRole("treeitem")).toHaveCount(2);
  await expect(row("Heading")).toHaveCount(0);
  await left().getByRole("searchbox", { name: "Filter layers" }).press("Escape");
  await expect(row("Heading")).toBeVisible();
});

for (const size of [
  { name: "960 × 600", width: 960, height: 600, zoom: 1 },
  { name: "1366 × 768 at 125% text", width: 1366, height: 768, zoom: 1.25 },
]) {
  test(`fits its toolbar in the left column's narrowest at ${size.name}, the rest in its "…" menu (#2729)`, async ({
    app,
  }) => {
    await sizeWindow(app, page, size);
    await openBothColumns(page);
    await showLayers();
    await narrowestColumn(page, "left");
    const toolbar = left().getByRole("toolbar", { name: "Layer actions" });

    // Every button whole, and nothing past the toolbar's end.
    await expect.poll(() => toolbar.evaluate(cutOffIn)).toEqual([]);
    for (const name of ["Rename", "Expand all", "Collapse all"]) {
      await expect(toolbar.getByRole("button", { name, exact: true })).toHaveCount(0);
    }

    // The menu's items work as the buttons did.
    const more = toolbar.getByRole("button", { name: "More layer actions" });
    const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
    await more.click();
    await item("Collapse All").click();
    await expect(row("Section")).toHaveAttribute("aria-expanded", "false");
    await expect(row("Heading")).toHaveCount(0);
    await more.click();
    await item("Expand All").click();
    await expect(row("Heading")).toBeVisible();
  });
}

test("keeps what Layers shows, its collapsed layers and filter, when the mode switches (R9)", async () => {
  await showLayers();
  const mode = (name: "Design" | "Content") => page.getByRole("radio", { name, exact: true });
  const filter = () => left().getByRole("searchbox", { name: "Filter layers" });

  await left().getByRole("button", { name: "Collapse all" }).click();
  await expect(row("Section")).toHaveAttribute("aria-expanded", "false");
  await mode("Content").click();
  await expect(mode("Content")).toHaveAttribute("data-state", "on");
  await expect(row("Section")).toHaveAttribute("aria-expanded", "false");
  await expect(row("Heading")).toHaveCount(0);

  await filter().fill("text");
  await mode("Design").click();
  await expect(mode("Design")).toHaveAttribute("data-state", "on");
  await expect(filter()).toHaveValue("text");
  await expect(tree().getByRole("treeitem")).toHaveCount(2);
});

test("in Content mode, leaves the canvas's right-clicks alone and Layers' menu to Rename", async ({
  app,
}) => {
  await showLayers();
  await page.getByRole("radio", { name: "Content", exact: true }).click();
  // The canvas's right-click gets the browser's own menu (Cut, Copy, Paste): not shown, as a
  // native menu left open on macOS stops the app from closing (#287).
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = () => undefined;
  });

  await clickOnCanvas(canvas().locator("h1"), { button: "right" });
  await expect(menu()).toHaveCount(0);

  await row("Heading").click({ button: "right" });
  await expect(menu()).toBeVisible();
  expect((await menuItems()).map(([label, on]) => [String(label).split("\n")[0], on])).toEqual([
    ["Rename", true],
    ["Duplicate", false],
    ["Save as Shared Section…", false],
    // Selecting changes no layout (M3).
    ["Select Similar", true],
    ["Select Parent", true],
    // Copying isn't a change to the layout: Content mode keeps it (M3).
    ["Cut", false],
    ["Copy", true],
    ["Paste", false],
    ["Paste as Linked Copy", false],
    ["Style This Heading…", false],
    ["Copy Style", false],
    ["Paste Style", false],
    ["Apply Look to Every Heading on This Page", false],
    ["Apply Look to Every Heading on the Site", false],
    // A note changes nothing on the page (UX-17), nor does reading help: in Content mode too.
    ["Add Note…", true],
    ["Help for This Element", true],
    ["Delete", false],
  ]);
  // Each item that's off says why, once under its run: Paste and Paste as Linked Copy share the
  // layout's lock, shown under the second (UR-13, #2251). dialog-fit opens this menu in Design mode.
  expect(await reasonlessItems(menu())).toEqual([]);
});

test("scrolls where it's taller than the room, and the keyboard reaches its end (#1677, LF-14)", async ({
  app,
}) => {
  // The shared Header's menu, with three reasons under its items, in the smallest window at 125%
  // text: taller than the room even under the title bar, where it opens (#1713), so it scrolls
  // (LF-14). At 100% it fits there now.
  await sizeWindow(app, page, { width: 960, height: 600, zoom: 1.25 });
  await clickOnCanvas(canvas().locator(componentSelector("header")).first(), {
    button: "right",
    position: { x: 40, y: 10 },
  });
  await expect(menu()).toBeVisible();
  const scrolls = () =>
    menu().evaluate((root) => ({
      scrolls: root.scrollHeight > root.clientHeight + 1,
      // A scrollbar shows that it scrolls, as the Edit menu's does at 600 px.
      scrollbar: ["auto", "scroll"].includes(getComputedStyle(root).overflowY),
    }));
  expect(await scrolls()).toEqual({ scrolls: true, scrollbar: true });

  // Down the arrow keys to Delete, the last item: in view once it has the focus. The menu takes the
  // focus as it opens, so the keys go to it, as a person's would after a right-click.
  const remove = menu().getByRole("menuitem", { name: /^Delete/ });
  // What each press found, for a failure to say what it saw (#1707): where the focus is, whether
  // the window has it, the highlighted item, and whether the menu is still open.
  const seen: string[] = [];
  const focusNow = () =>
    page.evaluate(() => {
      const active = document.activeElement;
      const name = (element: Element | null | undefined) =>
        element == null
          ? "none"
          : `${element.tagName.toLowerCase()}[${element.getAttribute("role") ?? ""}] "${(element.textContent ?? "").slice(0, 30)}"`;
      return [
        `focus ${name(active)}`,
        `window ${document.hasFocus() ? "has" : "lacks"} the focus`,
        `highlighted ${name(document.querySelector('[role="menu"] [data-highlighted]'))}`,
        `menu ${document.querySelector('[role="menu"]') === null ? "closed" : "open"}`,
      ].join(", ");
    });
  seen.push(`opened: ${await focusNow()}`);
  for (let step = 1; step <= 30; step++) {
    if (await remove.evaluate((item) => item === document.activeElement)) break;
    const was = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press("ArrowDown");
    // The menu moves the focus in a timer after the key (Radix's roving focus). A press before it
    // has moved aims at the same next item as the one before, so presses quicker than a slow
    // runner's timers came to one move (#1707). A person sees the highlight move before pressing
    // again: so does the test.
    await page
      .waitForFunction((from) => document.activeElement !== from, was, { timeout: OPEN_WAIT })
      .catch(() => undefined);
    seen.push(`press ${step}: ${await focusNow()}`);
  }
  await expect(remove, ["Delete never took the focus:", ...seen].join("\n")).toBeFocused();
  const box = await remove.boundingBox();
  const room = await menu().boundingBox();
  if (box === null || room === null) throw new Error("not shown");
  expect(box.y).toBeGreaterThanOrEqual(room.y - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height + 1);
});

test("opens under the title bar with all the room below it, where it fits neither side of the pointer (#1713)", async ({
  app,
}) => {
  // The Footer, in the middle of a 600 px window: its menu's items are taller than the room above
  // the pointer and the room below it. Puck's drag handle over it takes the click.
  await sizeWindow(app, page, { width: 960, height: 600 });
  const footer = canvas().locator(componentSelector("footer")).first();
  // Where it is once the canvas has fitted the page to the new room (anti-pattern 19).
  const box = await settled(footer, "the Footer", { at: false });
  const at = await rightClickOnCanvas(footer, { x: 40, y: box.height / 2 });
  const pointer = at.y;
  await expect(menu()).toBeVisible();
  // Beside the pointer, to its right, never under it (#1771).
  expect(await clearOfPointer(at.x, at.y), "the pointer clear of the menu").toBeGreaterThanOrEqual(
    3.5,
  );
  expect((await menu().boundingBox())?.x ?? 0).toBeGreaterThan(at.x);
  const { top, height, needed } = await menu().evaluate((root) => ({
    top: root.getBoundingClientRect().top,
    height: root.getBoundingClientRect().height,
    needed: root.scrollHeight,
  }));
  // The case this is about: room for it neither below the pointer nor above it, under the bar.
  expect(needed, "the menu fits beside the pointer: move the click").toBeGreaterThan(600 - pointer);
  expect(needed, "the menu fits above the pointer: move the click").toBeGreaterThan(pointer - 40);
  // Just under the 40 px title bar (TITLE_BAR_HEIGHT), not at the pointer.
  expect(top).toBeGreaterThanOrEqual(39);
  expect(top).toBeLessThanOrEqual(60);
  // As tall as its items, or all the room below the bar (less the window edge's padding).
  expect(height).toBeGreaterThanOrEqual(Math.min(needed, 600 - top - 16));
});

test("shows every item from Layers' last row, where the room above it is a few pixels short (#1713)", async ({
  app,
}) => {
  // The Footer's row, at the foot of Layers in a 600 px window: the room above the row, less the
  // menu's 4 px gap and its border, is just short of its items, which once made it scroll by 2 px.
  // Counted with both, it fits neither side and opens under the title bar instead.
  await sizeWindow(app, page, { width: 960, height: 600 });
  await openBothColumns(page);
  const footerRow = tree()
    .getByRole("treeitem", { name: /Footer/ })
    .last();
  // Where the right-click lands, as the window has it: a whole pixel, where the row's middle isn't.
  await page.evaluate(() =>
    window.addEventListener(
      "contextmenu",
      (event) => {
        document.documentElement.setAttribute(
          "data-test-pointer",
          `${event.clientX},${event.clientY}`,
        );
        // What the event was, for a failure to say (#1792): a keyboard's has button −1.
        const { button, buttons, detail, ctrlKey } = event;
        const pointerType = (event as PointerEvent).pointerType;
        document.documentElement.setAttribute(
          "data-test-event",
          JSON.stringify({ button, buttons, pointerType, detail, ctrlKey }),
        );
      },
      { capture: true, once: true },
    ),
  );
  await footerRow.click({ button: "right" });
  const [pointerX = 0, pointerY = 0] = (
    (await page.locator("html").getAttribute("data-test-pointer")) ?? ""
  )
    .split(",")
    .map(Number);
  await settled(menu(), "the menu", { at: false });
  const { top, scrolls } = await menu().evaluate((root) => ({
    top: root.getBoundingClientRect().top,
    scrolls: root.scrollHeight > root.clientHeight,
  }));
  expect(top).toBeGreaterThanOrEqual(39);
  expect(scrolls, "the menu scrolls, with room for all of it under the title bar").toBe(false);
  // Never under the pointer (#1771): beside it where lifted, above it where it fits there (on
  // macOS, whose text sets the menu a few pixels shorter).
  const anchor = await page
    .locator("span.fixed.size-0")
    .evaluateAll((spans) =>
      spans.map((span) => `${span.style.left},${span.style.top}`).join(" | "),
    );
  const event = await page.locator("html").getAttribute("data-test-event");
  expect(
    await clearOfPointer(pointerX, pointerY),
    `the pointer (${pointerX}, ${pointerY}) clear of the menu; the event ${event}; the menu opened from ${anchor}`,
  ).toBeGreaterThanOrEqual(3.5);
});

test("opens a lifted menu on the pointer's left near the window's right edge, clear of it (#1771)", async ({
  app,
}) => {
  // The canvas out to the window's right edge, and the Footer right-clicked near its right end:
  // no room for the menu on the pointer's right, so it opens on its left.
  await sizeWindow(app, page, { width: 960, height: 600 });
  await editor(page).right.getByRole("button", { name: "Hide Right Panels" }).click();
  const footer = canvas().locator(componentSelector("footer")).first();
  // Where it is once the canvas has fitted the page to the new room (anti-pattern 19).
  const box = await settled(footer, "the Footer", { at: false });
  const { x, y } = await rightClickOnCanvas(footer, { x: box.width - 20, y: box.height / 2 });
  await expect(menu()).toBeVisible();
  const shown = await settled(menu(), "the menu", { at: false });
  // The case this is about: lifted (just under the 40 px title bar), with no room on the right.
  expect(shown.y, "the menu wasn't lifted: move the click").toBeLessThanOrEqual(60);
  expect(shown.y).toBeGreaterThanOrEqual(39);
  expect(shown.x + shown.width, "the menu is on the pointer's left").toBeLessThan(x);
  expect(await clearOfPointer(x, y), "the pointer clear of the menu").toBeGreaterThanOrEqual(3.5);
});

test("opens the keyboard's menu inside the window for an element whose foot is below it (#1771)", async ({
  app,
}) => {
  // At 200%, the starter page's Section runs below the window; Shift+F10 opens its menu from its
  // foot, so the point is moved into the window first.
  await sizeWindow(app, page, { width: 960, height: 600 });
  await openBothColumns(page);
  const zoom = editor(page).toolbar.getByRole("combobox", { name: "Zoom" });
  // Once the editor has laid out at the new size: a zoom chosen while the canvas column still
  // changes size goes back to Fit (#1806).
  await settledFit(page);
  await zoom.selectOption("200%");
  await expect(zoom, "the canvas at 200%").toHaveValue("2");
  await row("Section").click();
  // Still at 200% once the Section is selected (#1800: on macOS the foot stayed where Fit puts it).
  await expect(zoom, "the canvas still at 200% with the Section selected").toHaveValue("2");
  // The outermost element holding the heading: the Section.
  const section = canvas()
    .locator(COMPONENT, { has: canvas().getByText(STARTER_HEADING) })
    .first();
  // Waits for the zoom to be drawn, not only for a still box: a box that hasn't started to move
  // yet is still too (#1800, macOS CI: measured at 100%, its foot at 204 px).
  const foot = async () => {
    const drawn = await section.boundingBox();
    return drawn === null ? 0 : drawn.y + drawn.height;
  };
  await expect
    .poll(foot, { timeout: timeForRun(OPEN_WAIT) })
    .toBeGreaterThan(600)
    .catch(async (error: unknown) => {
      // What the canvas showed instead, for #1800: its zoom, its frame and the Section's box.
      const frame = await page.locator(CANVAS_FRAME).boundingBox();
      throw new Error(
        `The Section's foot is in the window (${await foot()} px): zoom ${await zoom.inputValue()}, frame ${JSON.stringify(frame)}, Section ${JSON.stringify(await section.boundingBox())}`,
        { cause: error },
      );
    });
  await settled(section, "the section", { at: false });
  await page.locator(CANVAS_FRAME).focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu()).toBeVisible();
  const shown = await settled(menu(), "the menu", { at: false });
  expect(shown.y).toBeGreaterThanOrEqual(39);
  expect(shown.y + shown.height).toBeLessThanOrEqual(600);
});
