import type { Page } from "@playwright/test";
import { UNTIL_SAVED } from "./budget.js";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { chooseColour } from "./colour-picker.js";
import { cutSelects, cutText } from "./cut-text.js";
import { editor } from "./editor.js";
import {
  narrowestColumn,
  openBothColumns,
  scrollingSideways,
  sizeWindow,
  widenColumn,
} from "./fits.js";
import { hoverUntilShown } from "./hover.js";
import { chooseFromMenu, chooseFromSubmenu } from "./menus.js";
import { UNDO_STEP } from "./selectors.js";
import { expect, test } from "./test.js";

// The Edit panel (1.14): the selected element's fields, each change one labelled undo step.

/** The test's window: the fixture's (test.ts), or the relaunched app's after UX-13's restart. */
let page: Page;

// The fixture's window, its app launched and closed for each test; Undo History, the left
// column's second tab after Add, shown.
test.beforeEach(async ({ page: window }) => {
  page = window;
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

const canvas = () => editor(page).canvas;
/** The editor's right-hand panels, where the Edit panel is (not Puck's own field UI). */
const panel = () => editor(page).right;
const steps = () => editor(page).undoSteps;
/** The Heading's own colour field, apart from the Appearance group's colours (2.22). */
const headingColour = () => panel().locator('[data-field="color"]');
/** A device view in the canvas toolbar (1.15). */
/** Each field label's cell (#1719), which `cutText` measures. */
const LABELS = "[data-field-label]";
const deviceView = (name: "Desktop" | "Tablet" | "Mobile") =>
  editor(page).toolbar.getByRole("radio", { name });

/**
 * Every tab of the right column's strip lies inside the strip, left of the panel's search button
 * (#1781): at the column's 200 px minimum they had run under it, hiding Theme. Each keeps its
 * panel's name, as text or as an icon tab's accessible name.
 */
async function expectTabsClear(where: string): Promise<void> {
  const strip = panel().getByRole("tablist").first();
  const search = panel().getByRole("button", { name: /^Search / });
  await expect(search, `the panel's search, ${where}`).toBeVisible();
  const end = (await search.boundingBox())?.x ?? 0;
  const tabs = strip.getByRole("tab");
  await expect(tabs).toHaveCount(4);
  for (const name of ["Edit", "Media", "Site", "Theme"]) {
    const box = await strip.getByRole("tab", { name, exact: true }).boundingBox();
    expect(box, `${name}'s tab, ${where}`).not.toBeNull();
    expect(
      (box?.x ?? 0) + (box?.width ?? 0),
      `${name}'s tab ends before the search, ${where}`,
    ).toBeLessThanOrEqual(end + 1);
  }
}

/**
 * Selects the heading by clicking past the end of its text (clicking the text edits it), at its
 * bottom edge: once it is selected, its quick actions sit over its top edge, below the Header.
 */
async function selectHeading(): Promise<void> {
  await editor(page).selectHeading();
}

test.describe("Edit panel", () => {
  for (const size of [
    { name: "960 × 600", width: 960, height: 600, zoom: 1 },
    { name: "1366 × 768 at 125% text", width: 1366, height: 768, zoom: 1.25 },
    { name: "1440 × 900 at 150% text", width: 1440, height: 900, zoom: 1.5 },
  ]) {
    test(`cuts no field label short at ${size.name}, wrapping a long one between its words (#1719)`, async ({
      app,
    }) => {
      await sizeWindow(app, page, size);
      await openBothColumns(page);
      // The right column at its narrowest (ShellLayout's 200 px): the labels' least room.
      await narrowestColumn(page, "right");

      const left = editor(page).left;
      /** Each row's columns as laid out, for the report at the end. */
      const columns: string[] = [];
      /**
       * Every label of the selected element's Content and Style tabs, whole. A tab can have none
       * (a Text's words are edited on the canvas), but the element has some measured between them.
       */
      const expectWhole = async (element: string) => {
        let checked = 0;
        for (const tab of ["Content", "Style"]) {
          await panel().getByRole("tab", { name: tab, exact: true }).click();
          await expect(panel().getByRole("tabpanel", { name: tab, exact: true })).toBeVisible();
          await expect
            .poll(async () => (await cutText(panel(), LABELS)).cut, {
              message: `${element}'s ${tab} tab at ${size.name}`,
            })
            .toEqual([]);
          checked += (await cutText(panel(), LABELS)).checked;
          // The label column at least its longest word leaves the controls room: nothing scrolls
          // sideways, even in Linux's wider font at 150% (#1719).
          expect(await scrollingSideways(panel()), `${element}'s ${tab} tab`).toEqual([]);
          // A select too narrow for its choice shows it whole in a tooltip (#1781).
          expect((await cutSelects(panel())).cut, `${element}'s ${tab} tab's selects`).toEqual([]);
          columns.push(
            ...(await panel()
              .locator("[data-field]")
              .evaluateAll((rows) =>
                rows
                  // The group's grid, whose columns each row shares (a subgrid reports none).
                  .map((row) =>
                    row.parentElement === null
                      ? "none"
                      : getComputedStyle(row.parentElement).gridTemplateColumns,
                  )
                  .filter((c) => /^[\d.]+px [\d.]+px$/.test(c)),
              )),
          );
        }
        expect(checked, `${element}'s tabs have labels measured`).toBeGreaterThan(0);
      };
      const select = async (element: string) => {
        await left
          .getByRole("tree", { name: "Layers" })
          .getByRole("treeitem", { name: new RegExp(`^${element}`) })
          .first()
          .click();
        await expect(panel().getByRole("heading", { name: element, exact: true })).toBeVisible();
      };
      for (const element of ["Section", "Heading", "Text"]) {
        await select(element);
        await expectWhole(element);
      }
      // The strip's tabs, none under the panel's search, which a selection shows: folded to
      // icons once their names don't fit, each still named (#1781).
      await expectTabsClear(size.name);

      // On Tablet, a Section's "Space between elements" has its device dot and its arrow, and
      // its rows per device open under it (SP-5).
      await deviceView("Tablet").click();
      await select("Section");
      await panel().getByRole("tab", { name: "Style", exact: true }).click();
      await panel().getByRole("button", { name: "Space between elements on each device" }).click();
      await expect(panel().locator("[data-device]").first()).toBeVisible();
      await expect
        .poll(async () => (await cutText(panel(), LABELS)).cut, {
          message: `the Section on Tablet, its rows per device open, at ${size.name}`,
        })
        .toEqual([]);
      // Its label and the three devices' at least.
      expect((await cutText(panel(), LABELS)).checked).toBeGreaterThanOrEqual(4);
      await deviceView("Desktop").click();

      // A Button, an Image and a List, added: the starter page has none of them.
      for (const element of ["Button", "Image", "List"]) {
        await left.getByRole("tab", { name: "Add", exact: true }).click();
        await left.getByRole("tab", { name: "Elements", exact: true }).click();
        await left.getByRole("button", { name: element, exact: true }).click();
        await expect(panel().getByRole("heading", { name: element, exact: true })).toBeVisible();
        await expectWhole(element);
      }
      // The narrowest room the controls got, beside the widest label column, for the PR.
      const widths = columns.map((each) => each.split(" ").map((part) => Number.parseFloat(part)));
      const label = Math.max(...widths.map(([first = 0]) => first));
      const controls = Math.min(...widths.map(([, second = 0]) => second));
      console.log(
        `[labels] ${size.name}: label column up to ${label} px, controls at least ${controls} px`,
      );

      // Wide again, the names come back (#1781).
      await widenColumn(page, "right", 420);
      await expect(panel().getByRole("tab", { name: "Theme", exact: true })).toHaveText("Theme");
      await expectTabsClear(`${size.name}, wide again`);
    });
  }

  test("fails a label cut short or split inside a word, and a cut select without its tooltip, so the checks above catch them (#1719, #2050)", async ({
    app,
  }) => {
    await sizeWindow(app, page, { width: 960, height: 600 });
    await openBothColumns(page);
    await editor(page)
      .left.getByRole("tree", { name: "Layers" })
      .getByRole("treeitem", { name: /^Section/ })
      .first()
      .click();
    await panel().getByRole("tab", { name: "Style", exact: true }).click();
    const breaking = async (css: string) => {
      const sheet = await page.addStyleTag({ content: css });
      const found = await cutText(panel(), LABELS);
      await sheet.evaluate((element) => element.parentNode?.removeChild(element));
      return found;
    };
    // Cut with an ellipsis, as `truncate` cut them before #1719: no wrapping, the label's own too.
    const truncated = await breaking(
      "[data-field-label] { overflow: hidden; text-overflow: ellipsis; max-width: 40px; } [data-field-label], [data-field-label] * { white-space: nowrap !important; }",
    );
    expect(truncated.checked).toBeGreaterThan(0);
    expect(truncated.cut).toContain("Space between elements (wider than its box)");
    // A word broken anywhere, as `break-words` broke "element / s" beside the dot and arrow.
    const split = await breaking(
      "[data-field-label] { overflow-wrap: anywhere; flex-basis: auto; max-width: 40px; }",
    );
    expect(split.cut.some((text) => text.startsWith("Space between elements (split:"))).toBe(true);
    // Whole again with neither.
    expect((await cutText(panel(), LABELS)).cut).toEqual([]);

    // A select too narrow for its choice (#2050, dialog-fit's rule 9): `Select` measures it cut
    // and gives it the tooltip, which passes; with its tooltip taken off, the check fails it.
    const squeezed = await page.addStyleTag({ content: "select { width: 48px !important; }" });
    const visible = panel().locator("select").locator("visible=true");
    // Every one cut has its tooltip, once each has measured itself: one whose text still fits
    // gets none, so it isn't waited on (#2149).
    await expect.poll(async () => (await cutSelects(panel())).cut).toEqual([]);
    expect((await cutSelects(panel())).checked).toBeGreaterThan(0);
    // Taken off, each kept on its own select to put back after, so this step can sit anywhere in
    // the file, whatever is drawn again in between (#2149).
    await visible.evaluateAll((all) => {
      for (const each of all) {
        const tip = each.getAttribute("data-tooltip-text");
        if (tip === null) continue;
        each.setAttribute("data-kept-tooltip", tip);
        each.removeAttribute("data-tooltip-text");
      }
    });
    const cut = (await cutSelects(panel())).cut;
    // What it measured, in the fault: "Page colours (no tooltip: its text 96 px, the select…".
    expect(
      cut.some((text) =>
        /\(no tooltip: its text \d+ px, the select \d+ px, -?\d+ px of room\)$/.test(text),
      ),
    ).toBe(true);
    await panel()
      .locator("select[data-kept-tooltip]")
      .evaluateAll((all) => {
        for (const each of all) {
          each.setAttribute("data-tooltip-text", each.getAttribute("data-kept-tooltip") ?? "");
          each.removeAttribute("data-kept-tooltip");
        }
      });
    await squeezed.evaluate((element) => element.parentNode?.removeChild(element));
  });

  test("asks for a selection, then shows the selected element's fields", async () => {
    await expect(
      panel().getByText("Select an element on the page, or in Layers, to edit it."),
    ).toBeVisible();

    await selectHeading();

    await expect(panel().getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
    await expect(panel().getByLabel("Text", { exact: true })).toHaveValue(
      "Welcome to our business",
    );
  });

  test("changes the heading's size as one step, on the canvas too", async () => {
    await selectHeading();
    await panel().getByRole("tab", { name: "Style" }).click();

    await panel().getByLabel("Size", { exact: true }).selectOption("small");

    await expect(steps().first()).toHaveText("Changed Heading size");
    await expect(canvas().locator("h3.site-heading")).toHaveText("Welcome to our business");
  });

  test("offers the theme's colours by their names, one step a choice (1.37, UX-25)", async () => {
    await selectHeading();
    await panel().getByRole("tab", { name: "Style" }).click();
    await expect(headingColour().getByRole("radio", { name: "Brand" })).toBeVisible();

    await headingColour().getByRole("radio", { name: "Second accent" }).click();

    await expect(steps().first()).toHaveText("Changed Heading colour");
    await expect(headingColour().getByRole("radio", { name: "Second accent" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("gives a heading a shade of the brand colour at an opacity, shown on the canvas (ADR 0009)", async () => {
    await selectHeading();
    await panel().getByRole("tab", { name: "Style" }).click();
    const heading = canvas().locator(".site-heading");
    const plain = await heading.evaluate((element) => getComputedStyle(element).color);

    await headingColour().getByRole("radio", { name: "Brand" }).click();
    await headingColour().getByRole("radio", { name: "Shade 300" }).click();
    await headingColour().getByLabel("Opacity").selectOption("80");

    await expect(heading).toHaveClass(/text-primary-300\/80/);
    await expect
      .poll(() => heading.evaluate((element) => getComputedStyle(element).color))
      .not.toBe(plain);
    await expect(steps().first()).toHaveText("Changed Heading colour");
  });

  test("gives a heading another colour in Simple mode, from the picker, shown on the canvas (TC-2)", async () => {
    await selectHeading();
    await panel().getByRole("tab", { name: "Style" }).click();
    const heading = canvas().locator(".site-heading");

    // Simple mode, as the app starts: another colour is offered there too (#1219).
    await headingColour().getByRole("radio", { name: "Another colour…" }).click();
    await expect(steps().first()).toHaveText("Changed Heading colour");
    await chooseColour(
      page,
      headingColour().getByRole("button", { name: "Another colour" }),
      "#c0392b",
    );

    await expect(heading).toHaveClass(/text-\[#c0392b\]/);
    await expect
      .poll(() => heading.evaluate((element) => getComputedStyle(element).color))
      .toBe("rgb(192, 57, 43)");
    await expect(headingColour().getByText(/Off the theme/)).toBeVisible();
    await expect(steps().nth(1)).toHaveText("Changed Heading colour");
  });

  test("makes a heading's one-off one of your colours, as one step, which undo reverses (TC-3)", async () => {
    await selectHeading();
    await panel().getByRole("tab", { name: "Style" }).click();
    const heading = canvas().locator(".site-heading");
    await headingColour().getByRole("radio", { name: "Another colour…" }).click();
    await chooseColour(
      page,
      headingColour().getByRole("button", { name: "Another colour" }),
      "#c0392b",
    );
    await expect(heading).toHaveClass(/text-\[#c0392b\]/);

    // Used once: offered when asked for, named there and then (#1221).
    await headingColour().getByRole("button", { name: "Add to Your Colours…" }).click();
    const name = headingColour().getByRole("textbox", { name: "Name" });
    await name.fill("Brick");
    await headingColour().getByRole("button", { name: "Add to Your Colours", exact: true }).click();

    // Made once Version History has saved a version before it (4.6): slow on a busy runner (#1928).
    await expect(headingColour().getByRole("radio", { name: "Brick" })).toBeChecked(UNTIL_SAVED);
    await expect(heading).not.toHaveClass(/text-\[#c0392b\]/);
    // The same colour, as the theme writes its colours: #c0392b in OKLCH.
    await expect
      .poll(() => heading.evaluate((element) => getComputedStyle(element).color))
      .toMatch(/^oklch\(0\.543\d* 0\.17\d* 29\.\d+\)$/);
    await expect(steps().first()).toHaveText("Made “Brick” one of your colours");

    await page.keyboard.press("ControlOrMeta+z");
    await expect(heading).toHaveClass(/text-\[#c0392b\]/);
    await expect(headingColour().getByRole("radio", { name: "Brick" })).toHaveCount(0);
    // Back on the one-off, used once: not offered again until asked.
    await expect(headingColour().getByRole("form")).toHaveCount(0);
    await expect(
      headingColour().getByRole("button", { name: "Add to Your Colours…" }),
    ).toBeVisible();
  });

  test("lists a one-off in Theme Studio, goes to its use, and adds it to your colours (TC-4)", async ({
    app,
  }) => {
    await selectHeading();
    await panel().getByRole("tab", { name: "Style" }).click();
    await headingColour().getByRole("radio", { name: "Another colour…" }).click();
    await chooseColour(
      page,
      headingColour().getByRole("button", { name: "Another colour" }),
      "#c0392b",
    );
    await page.keyboard.press("Escape");

    // Colours outside your theme (#1222): the heading's colour, and where it is. Simple mode names
    // it by its place, not its code (#1738).
    await chooseFromMenu(app, page, "Site", "Theme Studio…");
    const studio = page.getByRole("dialog", { name: "Theme Studio" });
    await studio.getByRole("tab", { name: "Colours" }).click();
    const listed = studio.getByRole("listitem", { name: "Other colour 1" });
    await expect(listed.getByText("Used once")).toBeVisible();
    await listed.getByRole("button", { name: /^Show Heading on / }).click();
    await expect(studio).toHaveCount(0);
    await expect(panel().getByRole("heading", { name: "Heading", exact: true })).toBeVisible();

    await chooseFromMenu(app, page, "Site", "Theme Studio…");
    await studio.getByRole("tab", { name: "Colours" }).click();
    await listed.getByRole("button", { name: "Add to Your Colours…" }).click();
    await listed.getByRole("textbox", { name: "Name" }).fill("Brick");
    await listed.getByRole("button", { name: "Add to Your Colours", exact: true }).click();
    // Made once Version History has saved a version before it (4.6), as in TC-3 (#1928).
    await expect(studio.getByText("Your site uses only your theme's colours.")).toBeVisible(
      UNTIL_SAVED,
    );
    await expect(steps().first()).toHaveText("Made “Brick” one of your colours");
  });

  test("copies a heading's style onto another heading, as one step (1.37, UX-14)", async ({
    app,
  }) => {
    await selectHeading();
    await page.keyboard.press("ControlOrMeta+d");
    await expect(canvas().locator(".site-heading")).toHaveCount(2);
    // The copy is selected: make it small, and copy its style.
    await panel().getByRole("tab", { name: "Style" }).click();
    await panel().getByLabel("Size", { exact: true }).selectOption("small");
    await expect(canvas().locator("h3.site-heading")).toHaveCount(1);
    await page.keyboard.press("ControlOrMeta+Alt+c");

    // The first heading, still large, gets it from the Edit menu.
    const first = canvas().locator("h1.site-heading");
    const box = await first.boundingBox();
    if (box === null) throw new Error("Heading not visible");
    await clickOnCanvas(first, { position: { x: box.width * 0.97, y: box.height - 2 } });
    await chooseFromSubmenu(app, page, "Edit", "Style", "Paste Style");

    await expect(canvas().locator("h3.site-heading")).toHaveCount(2);
    await expect(steps().first()).toHaveText("Pasted style on Heading");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(canvas().locator("h3.site-heading")).toHaveCount(1);
  });

  test("gives every heading on the page one heading's look, as one step (2.27, ST-4)", async ({
    app,
  }) => {
    await selectHeading();
    await page.keyboard.press("ControlOrMeta+d");
    await expect(canvas().locator(".site-heading")).toHaveCount(2);
    // The copy is selected: give it a large shadow, and its look to the other heading.
    await panel().getByRole("tab", { name: "Style" }).click();
    await panel().getByLabel("Shadow", { exact: true }).selectOption("large");
    const shadowed = canvas().locator(".site-heading[class*='shadow-lg!']");
    await expect(shadowed).toHaveCount(1);
    await chooseFromSubmenu(app, page, "Edit", "Style", "Apply Look to Every Heading on This Page");

    await expect(shadowed).toHaveCount(2);
    await expect(steps().first()).toHaveText("Applied the Heading look to 1 other");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(shadowed).toHaveCount(1);
  });

  test("makes one step of typing in a text field", async () => {
    await selectHeading();
    const field = panel().getByLabel("Text", { exact: true });

    await field.click();
    await placeCaret(field, "end");
    await page.keyboard.type(" today", { delay: 20 });
    await expect(canvas().locator(".site-heading")).toHaveText("Welcome to our business today");
    // Leaving the field ends the visit.
    await panel().getByRole("tab", { name: "Style" }).click();

    await expect(steps()).toHaveText(["Edited Heading text", "Opened page"]);
  });
});

test("undoes with Ctrl/Cmd+Z in a panel field through the site's history (ADR 0004)", async () => {
  await selectHeading();
  const field = panel().getByLabel("Text", { exact: true });
  await field.click();
  await placeCaret(field, "end");
  await page.keyboard.type("!", { delay: 20 });
  await expect(steps().first()).toHaveText("Edited Heading text");

  await page.keyboard.press("ControlOrMeta+z");

  await expect(field).toHaveValue("Welcome to our business");
  await expect(canvas().locator(".site-heading")).toHaveText("Welcome to our business");
  await expect(page.locator(`${UNDO_STEP}[aria-current="step"]`)).toHaveText("Opened page");
});

/**
 * Selects the first Section ({@link selectSection}) and shows its Style tab: the panel opens a
 * section on Content, where its background image is (2.26).
 */
async function selectSectionStyle(): Promise<void> {
  await selectSection(page);
  await panel().getByRole("tab", { name: "Style" }).click();
}

test("sets a padding for the Mobile view only, shown and cleared with its dot (F-ED-4, UX-19)", async () => {
  const section = canvas().locator(".site-section");
  await deviceView("Mobile").click();
  await selectSectionStyle();

  // A new site's Section has Medium padding above and below, so each side has its own row (1.32).
  const top = panel().getByRole("radiogroup", { name: "Space inside Top" });
  await top.getByRole("radio", { name: "S", exact: true }).click();

  await expect(steps().first()).toHaveText("Changed Section space inside on Mobile");
  const dot = panel().getByRole("button", { name: /^Space inside: set for Mobile only/ });
  await expect(dot).toBeVisible();
  await expect(section).toHaveClass(/(^| )px-4 pt-8 pb-16 md:py-16( |$)/);

  // The canvas toolbar keeps the selection when the view changes (U3): the panel shows Desktop's.
  await deviceView("Desktop").click();
  await expect(panel().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
  await expect(panel().locator("[data-device-dot]")).toHaveCount(0);
  await expect(top.getByRole("radio", { name: "M", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Another mode re-renders the canvas: the view stays, rather than one picked for the window.
  await deviceView("Mobile").click();
  await page.getByRole("radio", { name: "Content", exact: true }).click();
  await expect(deviceView("Mobile")).toHaveAttribute("aria-checked", "true");
  await expect(section).toHaveCSS("padding-top", "32px");

  // The accent dot clears Mobile's own value, as one step: the dot turns grey.
  await page.getByRole("radio", { name: "Design", exact: true }).click();
  await selectSectionStyle();
  await dot.click();
  await expect(steps().first()).toHaveText("Reset Section space inside on Mobile");
  await expect(
    panel()
      .getByRole("img", { name: /^Space inside: same as Desktop on Mobile/ })
      .first(),
  ).toBeVisible();
  await expect(section).toHaveCSS("padding-top", "64px");
});

test("reverses a section's colours, on the canvas too, as one step (2.4, F-DS-3)", async () => {
  const section = canvas().locator(".site-section");
  const colours = () =>
    section.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, text: style.color };
    });
  const before = await colours();
  await selectSectionStyle();

  await panel().getByLabel("Colours", { exact: true }).selectOption("inverse");

  await expect(steps().first()).toHaveText("Changed Section colours");
  await expect(section).toHaveAttribute("data-theme", "wf_inverse");
  // The theme's reversed colours: a dark band on the light page, its text light.
  await expect.poll(async () => (await colours()).background).not.toBe(before.background);
  expect((await colours()).text).not.toBe(before.text);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(section).not.toHaveAttribute("data-theme");
});

test("underlines a section's title from its Appearance group, as one step (2.22, ST-1)", async () => {
  const title = canvas().locator(".site-hero h1");
  const left = editor(page).left;
  // Added with nothing selected, a Hero goes at the end of the page, and is selected.
  await left.getByRole("tab", { name: "Add" }).click();
  await left.getByRole("button", { name: "Hero", exact: true }).click();
  await expect(title).toBeVisible();
  await panel().getByRole("tab", { name: "Style" }).click();
  await expect(panel().getByRole("button", { name: "Appearance", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );

  await panel().getByRole("switch", { name: "Underline" }).click();

  await expect(title).toHaveClass(/(^| )underline!( |$)/);
  await expect
    .poll(() => title.evaluate((element) => getComputedStyle(element).textDecorationLine))
    .toBe("underline");
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
  await expect(steps().first()).toHaveText("Changed Hero underline");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).not.toHaveClass(/underline!/);
});

test("remembers the option groups closed for a kind of element, after a restart (UX-13)", async ({
  relaunch,
}) => {
  // Two launches and a close: on a busy machine each launch takes about 20 s (#1099).
  test.slow();
  await selectHeading();
  await panel().getByRole("tab", { name: "Style" }).click();
  const appearance = panel().getByRole("button", { name: "Appearance", exact: true });
  await appearance.click();
  await expect(appearance).toHaveAttribute("aria-expanded", "false");

  // The same user data, so the same preferences.
  page = (await relaunch()).page;
  await selectHeading();
  await panel().getByRole("tab", { name: "Style" }).click();
  await expect(panel().getByRole("button", { name: "Appearance", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test.describe("a select that's off and cut (#2049)", () => {
  test.use({
    siteFile: {
      name: "Bakery",
      build: (site) => {
        // A Button with no hover effect: its Movement is off, on a choice too long for the column.
        site.pages[site.homePageId]?.doc.content.push({
          type: "Section",
          props: {
            id: "visit",
            content: [
              {
                type: "Button",
                props: {
                  id: "find-us",
                  label: "Find us",
                  hover: "none",
                  hoverEasing: "gentle",
                  link: { kind: "url", href: "https://example.com" },
                },
              },
            ],
          },
        });
      },
    },
  });

  test("shows its choice whole on pointing at it, and why it's off under it", async ({ app }) => {
    await sizeWindow(app, page, { width: 960, height: 600 });
    await openBothColumns(page);
    await narrowestColumn(page, "right");
    const left = editor(page).left;
    await left.getByRole("tab", { name: "Layers", exact: true }).click();
    await left.getByRole("treeitem", { name: /Button/ }).click();
    await panel().getByRole("tab", { name: "Style", exact: true }).click();

    const row = panel().locator('[data-field="hoverEasing"]');
    const movement = row.getByRole("combobox");
    await expect(movement).toBeDisabled();
    // Cut: `Select` gives its trigger the text its tooltip shows only then.
    await expect(movement).toHaveAttribute("data-tooltip-text", "Gentle stop");
    // Natively disabled, it still gets the pointer: only a real browser shows that.
    await hoverUntilShown(movement, page.getByRole("tooltip"), left);
    // The choice alone: why it's off is said once, under it.
    await expect(page.getByRole("tooltip")).toHaveText("Gentle stop");
    await expect(row.locator('[data-slot="disabled-reason"]')).toBeVisible();
  });
});
