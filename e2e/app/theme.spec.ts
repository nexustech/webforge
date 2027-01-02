import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { themePreset } from "@webforge/themes";
import { OPEN_WAIT, timeForRun, UNTIL_SAVED } from "./budget.js";
import { chooseColour, expectSwatchShows } from "./colour-picker.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expectGone } from "./gone.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import type { RendererWindow } from "./sites.js";
import { stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// The Theme tab (2.3a): switching the theme asks first, saying how many pages it changes, and is
// one undo step; a colour hard to read says so under it (WCAG AA). Theme Studio (2.3b): opened
// from the View menu, a theme card switches the theme the same way, and Ctrl/Cmd+Z undoes it from
// inside the dialog, which shares the site's history (P5). Each test's app is the fixture's
// (test.ts), on a new site.

/** The test's own files: a photo, and the sites it opens itself. */
let dir: string;

test.beforeEach(({ folder }) => {
  // The fixture's folder (test.ts), removed once the app has closed (#2342).
  dir = folder;
});

/** The open site's theme, as the main process keeps it. */
async function themeOf(page: Page): Promise<{ preset: string; colors: Record<string, unknown> }> {
  const read = (await page.evaluate(() =>
    (window as unknown as RendererWindow).webforge.project.readSite(),
  )) as { site: { theme: { preset: string; colors: Record<string, unknown> } } };
  return read.site.theme;
}

/** `page`, the editor on the site, with its Theme tab shown. */
async function openTheme(page: Page): Promise<Page> {
  await editor(page).right.getByRole("tab", { name: "Theme", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Theme: Light" })).toBeVisible();
  return page;
}

test("switching the theme asks first, with the pages it changes, and is one undo step", async ({
  page,
}) => {
  await openTheme(page);
  const canvasHeading = editor(page).canvas.locator("h1").first();

  await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("bistro");
  const ask = page.getByRole("alertdialog", { name: "Switch to the theme “Bistro”?" });
  // Every page: the home page and Page not found.
  await expect(ask).toContainText("2 pages of your site will change.");
  await answerQuestion(ask, "Cancel", "The question to switch theme");
  expect((await themeOf(page)).preset).toBe("light");

  await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("bistro");
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Switch Theme",
    "The question to switch theme",
  );
  await expect(page.getByRole("heading", { name: "Theme: Bistro" })).toBeVisible(UNTIL_SAVED);
  // The main process has the site once the change reaches it.
  await expect.poll(async () => (await themeOf(page)).preset, UNTIL_SAVED).toBe("bistro");
  // The canvas takes the theme's heading font.
  const heading = themePreset("bistro")?.fonts.heading.family ?? "";
  await expect(canvasHeading).toHaveCSS("font-family", new RegExp(heading));

  await page.getByRole("tab", { name: "Undo History" }).click();
  // Newest first.
  await expect(editor(page).undoSteps).toHaveText(["Changed theme to “Bistro”", "Opened page"]);
  await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Theme: Light" })).toBeVisible();
  await expect.poll(async () => (await themeOf(page)).preset, UNTIL_SAVED).toBe("light");
});

test("a colour hard to read says so under it at once, in words, with a shade that reads (#1174)", async ({
  page,
}) => {
  await openTheme(page);
  const brand = page.locator('[data-field="color.primary"]');
  await expect(brand.getByRole("listitem")).toHaveCount(0);
  // No codes as the tab opens (TS-20): no hex code, and one text size for the site.
  const theme = editor(page).right;
  await expect(theme.getByRole("textbox", { name: /hex code/ })).toHaveCount(0);
  await expect(theme.getByRole("combobox", { name: "Text size" })).toHaveValue("standard");
  await expect(theme.getByText(/\d\s?px\b/)).toHaveCount(0);

  // A pale brand colour, from the picker.
  await chooseColour(page, brand.getByRole("button", { name: "Brand" }), "#d8d4ff");
  // At once, nothing asked (LF-15): its toast says how far it reached, with Undo. A built-in
  // theme is read-only (2.23): the first change saves the person's own version, unasked.
  await expect(page.getByText(/^Brand colour changed on \d+ pages?$/)).toBeVisible(UNTIL_SAVED);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Before the panel is left, in the words Site Check's row has.
  await expect(brand.getByText("Brand is hard to read on Surface", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await themeOf(page)) as unknown, UNTIL_SAVED)
    .toMatchObject({ own: { name: "Light (yours)" } });

  await brand.getByRole("button", { name: "Use a darker shade" }).click();
  await expect(brand.getByRole("listitem")).toHaveCount(0);
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps.first()).toHaveText("Changed brand colour");
});

test("a folded group opens, changes the theme a step at a time, and stays as it was left (TS-20)", async ({
  page,
}) => {
  await openTheme(page);
  const theme = editor(page).right;
  const heading = (name: string) => theme.getByRole("button", { name, exact: true });
  await expect(heading("Every colour")).toHaveAttribute("aria-expanded", "false");

  await heading("Every colour").click();
  const neutral = theme.getByRole("textbox", { name: "Neutral hex code", exact: true });
  await neutral.fill("#223344");
  await neutral.press("Enter");
  await expect(page.getByText(/^Neutral colour changed on \d+ pages?$/)).toBeVisible(UNTIL_SAVED);

  await heading("Size of each kind of text").click();
  await theme.getByRole("combobox", { name: "Heading 1", exact: true }).selectOption("sm");
  await expect(editor(page).canvas.locator("h1").first()).toHaveCSS("font-size", "14px");
  // One of them sized on its own, so the one Text size says so.
  await expect(theme.getByRole("combobox", { name: "Text size" })).toHaveValue("own");

  // What only Theme Studio had (TS-23): a weight, and a colour of reversed sections.
  await heading("Weight and line height").click();
  await theme.getByRole("combobox", { name: "Heading 1 weight" }).selectOption({ label: "Light" });
  await expect(editor(page).canvas.locator("h1").first()).toHaveCSS("font-weight", "300");
  await heading("Every colour").click();
  await heading("Reversed sections").click();
  const reversed = theme.getByRole("textbox", { name: "Neutral hex code", exact: true });
  await reversed.fill("#445566");
  await reversed.press("Enter");
  await expect(
    page.getByText(/^Neutral colour changed in reversed sections on \d+ pages?$/),
  ).toBeVisible(UNTIL_SAVED);
  await heading("Every colour").click();

  // Another tab shown, then this one again.
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps).toHaveText([
    "Changed Neutral colour in reversed sections",
    "Changed text style for Heading 1",
    "Changed text size for Heading 1",
    "Changed Neutral colour",
    "Opened page",
  ]);
  await theme.getByRole("tab", { name: "Site", exact: true }).click();
  await theme.getByRole("tab", { name: "Theme", exact: true }).click();
  await expect(heading("Every colour")).toHaveAttribute("aria-expanded", "true");
  await expect(heading("Borders")).toHaveAttribute("aria-expanded", "false");
});

test("Theme Studio opens from the View menu, switches theme from a card, and undoes it there", async ({
  app,
  page,
}) => {
  await openTheme(page);
  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = page.getByRole("dialog", { name: "Theme Studio" });
  await expect(studio.getByRole("button", { name: /Light/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await studio.getByRole("button", { name: /Atelier/ }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Switch Theme",
    "The question to switch theme",
  );
  // In use once Version History has saved its version (4.6), which a slow runner takes over 5 s
  // to do (#1694).
  await expect(studio.getByRole("button", { name: /Atelier/ })).toHaveAttribute(
    "aria-pressed",
    "true",
    UNTIL_SAVED,
  );
  await expect.poll(async () => (await themeOf(page)).preset, UNTIL_SAVED).toBe("atelier");
  // Switched once Version History's version is saved (4.6), while the question may still fade out.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  // The card keeps the focus: the site's undo, from inside Theme Studio.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(studio.getByRole("button", { name: /Light/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(async () => (await themeOf(page)).preset, UNTIL_SAVED).toBe("light");
  // And its redo.
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(async () => (await themeOf(page)).preset, UNTIL_SAVED).toBe("atelier");
});

test("Undo with a slider held in Theme Studio takes back its change, not the step before (#3262)", async ({
  app,
  page,
}) => {
  const { left, canvas } = editor(page);
  await left.getByRole("tab", { name: "Add" }).click();
  await left.getByRole("button", { name: "Hero", exact: true }).click();
  await expect(canvas.locator(".site-hero")).toHaveCount(1);
  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = page.getByRole("dialog", { name: "Theme Studio" });
  await studio.getByRole("tab", { name: "Sections and elements" }).click();
  await studio
    .getByRole("combobox", { name: "Section or element to style" })
    .selectOption({ value: "Image" });
  const slider = studio.locator('[data-field="hoverSpeed"]').getByRole("slider");
  await slider.scrollIntoViewIfNeeded();
  const before = await slider.inputValue();
  const box = await slider.boundingBox();
  if (box === null) throw new Error("The slider isn't on the page.");
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 4 });
  await expect(slider).not.toHaveValue(before);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(slider).toHaveValue(before, UNTIL_SAVED);
  await page.mouse.up();
  // The Hero's step, the one before, stays.
  await expect(canvas.locator(".site-hero")).toHaveCount(1);
});

test("Theme Studio's Text tab stays put as a font pairing with a longer line is chosen (#2434)", async ({
  app,
  page,
}) => {
  await openTheme(page);
  for (const size of [
    { width: 960, height: 600 },
    { width: 960, height: 600, zoom: 1.25 },
  ]) {
    await sizeWindow(app, page, size);
    await chooseFromMenu(app, page, "Site", "Theme Studio…");
    const studio = page.getByRole("dialog", { name: "Theme Studio" });
    await studio.getByRole("tab", { name: "Text", exact: true }).click();
    const pairing = studio.getByRole("combobox", { name: "Font pairing" });
    const tops = () =>
      studio
        .locator("[data-setting]")
        .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().top)));
    const description = () =>
      pairing.evaluate(
        (select) =>
          document.getElementById(select.getAttribute("aria-describedby") ?? "")?.textContent,
      );
    await expect(pairing).toHaveValue("simple");
    const before = await tops();
    const plain = await description();
    expect(before.length).toBeGreaterThan(3);

    // Simple's line takes one line at this size, and Technical's two.
    await pairing.selectOption("technical");
    await expect.poll(description, UNTIL_SAVED).not.toBe(plain);
    expect(await tops()).toEqual(before);
    await pairing.selectOption("simple");
    await expect.poll(description, UNTIL_SAVED).toBe(plain);
    expect(await tops()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(studio).toHaveCount(0);
  }
});

test("a photo in Media proposes brand colours, read on this computer, used as one step (PG-2)", async ({
  app,
  page,
}) => {
  await openTheme(page);
  const photo = join(dir, "Shop front.jpg");
  writeFileSync(photo, heroPhoto());
  await stubFileDialogs(app, photo);
  await page.getByRole("tab", { name: "Media" }).click();
  await page
    .getByRole("region", { name: "Media" })
    .getByRole("button", { name: "Add images or files…" })
    .click();
  await expect(
    page.getByRole("region", { name: "Media" }).getByRole("button", { name: "Shop front.jpg" }),
  ).toBeVisible();

  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = page.getByRole("dialog", { name: "Theme Studio" });
  await studio.getByRole("tab", { name: "Colours" }).click();
  await studio.getByRole("button", { name: "Colours from an image…" }).click();
  const picker = page.getByRole("dialog", { name: "Choose an image" });
  await expect(picker.getByRole("option", { name: /Shop front/ })).toBeVisible();
  await page.keyboard.press("Enter");

  // The canvas could read the thumbnail (Media's scheme allows CORS): a proposal, not a problem.
  await expect(studio.getByRole("list", { name: "Colours from “Shop front.jpg”" })).toBeVisible();
  const before = (await themeOf(page)).colors.primary;
  await studio.getByRole("button", { name: "Use These Colours" }).click();
  // At once, nothing asked (LF-15). The change waits for a version of the site saved before it
  // (`beforeUnaskedChange`), written to disk: longer than the poll's 5 s on a busy runner (#1147).
  await expect
    .poll(async () => (await themeOf(page)).colors.primary, UNTIL_SAVED)
    .not.toEqual(before);

  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps.first()).toHaveText(
    "Changed brand colours from “Shop front.jpg”",
  );
});

test("Theme Studio's colour picker chooses a colour in its dialog, and Escape and Cancel leave it (5.26, #1408)", async ({
  app,
  page,
}) => {
  // After Done, the closed picker stayed in the page past 5 s on Windows CI, twice (5 Dec). Not
  // the version save the first change waits for: slowed 10 s, the picker still goes at once. Run
  // alone 20 times, and in the whole Windows shard 5 times, it never failed again (#1671, #1777).
  // Its waits say what kept it (expectGone), wherever it runs.
  await openTheme(page);
  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = page.getByRole("dialog", { name: "Theme Studio" });
  await studio.getByRole("tab", { name: "Colours" }).click();
  // In its table of colours: Brand's row, the page's column.
  const brand = studio.getByRole("button", { name: "Brand Page", exact: true });

  // Escape closes the picker only, and keeps the colour it had.
  const before = (await themeOf(page)).colors.primary;
  await brand.click();
  const picker = page.getByRole("dialog", { name: "Colour picker" });
  await picker.getByRole("slider", { name: "Hue" }).press("End");
  await page.keyboard.press("Escape");
  await expectGone(picker, "The Colour picker, after Escape");
  await expect(studio).toBeVisible();
  expect((await themeOf(page)).colors.primary).toEqual(before);

  // Cancel does as Escape does, and closes the picker only, not Theme Studio (#1408).
  await brand.click();
  await picker.getByRole("slider", { name: "Hue" }).press("End");
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expectGone(picker, "The Colour picker, after Cancel");
  await expect(studio).toBeVisible();
  expect((await themeOf(page)).colors.primary).toEqual(before);

  // Done's two steps run on Linux and macOS only: the one that stalled on Windows CI, and the
  // typed code, which `chooseColour` closes with Done too (#1671, #1777). More time for it on
  // Windows would hide a stall. The picker's Done is still checked on Windows, by the specs that
  // take `chooseColour` with the Edit panel's swatches; Theme Studio's own swatch saving the
  // colour to the theme is checked on Linux and macOS only.
  if (process.platform === "win32") {
    test.info().annotations.push({
      type: "skipped on Windows",
      description: "Done's two steps, after the picker stalled there (#1671, #1777)",
    });
    return;
  }

  // Done chooses the colour shown, and closes the picker only.
  await brand.click();
  await picker.getByRole("slider", { name: "Hue" }).press("End");
  const shown = await picker.getByRole("textbox", { name: "Hex code" }).inputValue();
  await picker.getByRole("button", { name: "Done" }).click();
  await expectGone(picker, "The Colour picker, after Done");
  await expect(studio).toBeVisible();
  await expectSwatchShows(brand, shown, UNTIL_SAVED);

  // A code typed in: chosen once the picker closes.
  await chooseColour(page, brand, "#c0392b");
  await expectSwatchShows(brand, "#c0392b");
  await expect
    .poll(async () => (await themeOf(page)).colors.primary, UNTIL_SAVED)
    .not.toEqual(before);
});

test("a change to a built-in theme saves the person's own, which another site can use (2.23)", async ({
  page: firstPage,
  relaunch,
}) => {
  // Both sites on one computer: the same user data, which the relaunch below keeps (test.ts).
  let page = firstPage;
  await editor(page).right.getByRole("tab", { name: "Theme", exact: true }).click();

  // Saved without asking, named after the built-in theme (LF-15).
  await page.getByRole("combobox", { name: "Card style" }).selectOption("raised");
  await expect(page.getByRole("heading", { name: "Theme: Light (yours)" })).toBeVisible(
    UNTIL_SAVED,
  );
  await expect
    .poll(async () => (await themeOf(page)) as unknown, UNTIL_SAVED)
    .toMatchObject({ preset: "light", own: { name: "Light (yours)" } });

  // Another site on the same computer lists it first, and uses it.
  const other = join(dir, "Other.wforge");
  ProjectStore.create(other, { name: "Other" }).close();
  ({ page } = await relaunch({ args: [other] }));
  await editor(page).right.getByRole("tab", { name: "Theme", exact: true }).click();
  const themes = page.getByRole("combobox", { name: "Theme", exact: true });
  await expect(themes.locator("option").first()).toHaveText("Light (yours)");
  await themes.selectOption({ label: "Light (yours)" });
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Switch Theme",
    "The question to switch theme",
  );
  await expect(page.getByRole("heading", { name: "Theme: Light (yours)" })).toBeVisible(
    UNTIL_SAVED,
  );
  await expect
    .poll(async () => (await themeOf(page)) as unknown, UNTIL_SAVED)
    .toMatchObject({ own: { name: "Light (yours)" } });
});

test("the first change to a built-in theme keeps the Theme tab's place and the focus (#2434)", async ({
  page,
}) => {
  await openTheme(page);
  const card = page.getByRole("combobox", { name: "Card style" });
  // The Theme tab's fields: the tab panel nearest the control, inside the right column's own.
  const fields = card.locator("xpath=ancestor::*[@role='tabpanel'][1]");
  // Scrolled down to the card style, as someone changing it would be, with the focus on it. The
  // focus first: focusing scrolls a control into view, so the place is read after it.
  await fields.evaluate((element) => {
    element.scrollTop = Math.min(300, element.scrollHeight - element.clientHeight);
  });
  await card.focus();
  const scrolled = await fields.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  // Marked, to tell the same elements from new ones drawn in their place.
  await card.evaluate((element) => element.setAttribute("data-e2e-mark", "card"));
  await fields.evaluate((element) => element.setAttribute("data-e2e-mark", "fields"));

  await card.selectOption("raised");
  await expect(page.getByRole("heading", { name: "Theme: Light (yours)" })).toBeVisible(
    UNTIL_SAVED,
  );

  // The heading names the person's own copy now, and the fields are where they were, though the
  // words under Theme changed (#2109).
  await expect(page.getByText("A theme of your own, which began as “Light”")).toBeAttached();
  await expect(page.locator('[data-e2e-mark="card"]')).toBeFocused();
  const same = page.locator('[data-e2e-mark="fields"]');
  await expect(same).toHaveCount(1);
  // A reset to the top never comes back, so polling loses nothing, and a failure shows both.
  await expect.poll(() => same.evaluate((element) => element.scrollTop)).toBe(scrolled);
});

test.describe(() => {
  // A site file of the test's own, which a relaunch opens again: a new site's goes as its app closes.
  test.use({ siteFile: { name: "Theme", build: () => undefined } });

  test("Animations is one step for the whole site, Off until chosen, and leaves a built-in theme built in (5.46)", async ({
    page: opened,
    relaunch,
  }) => {
    const page = await openTheme(opened);
    const animations = page.getByRole("combobox", { name: "Animations", exact: true });
    // Absent is Off, which the row shows for a site that never set it.
    await expect(animations).toHaveValue("off");

    await animations.selectOption("lively");
    await expect
      .poll(async () => (await themeOf(page)) as unknown, UNTIL_SAVED)
      .toMatchObject({ preset: "light", animations: "lively" });
    // The site's choice, not the look's: no copy of Light is saved as the person's own.
    await expect(page.getByRole("heading", { name: "Theme: Light", exact: true })).toBeVisible();
    expect(((await themeOf(page)) as { own?: unknown }).own).toBeUndefined();

    // One step, named, that Undo takes back.
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(animations).toHaveValue("off");
    await expect
      .poll(async () => ((await themeOf(page)) as { animations?: unknown }).animations, UNTIL_SAVED)
      .toBeUndefined();
    await animations.selectOption("subtle");
    await expect
      .poll(async () => ((await themeOf(page)) as { animations?: unknown }).animations, UNTIL_SAVED)
      .toBe("subtle");

    // Kept with the site: closed and opened again, the row says so. The site file again (test.ts),
    // on new user data, as on another computer: the setting can only have come from the file.
    const reopened = await openTheme((await relaunch({ freshUserData: true })).page);
    await expect(reopened.getByRole("combobox", { name: "Animations", exact: true })).toHaveValue(
      "subtle",
    );
  });
});

/** What a Sections and elements preview shows, as drawn on screen (#1712). */
type Drawn = {
  /** Its box's height. */
  readonly height: number;
  /** Its smallest text's size: its font size times the frame's scale; none without text. */
  readonly text: number | null;
  /** A rule's height (a Divider's); none without one. */
  readonly rule: number | null;
  /** What's fixed or sticky, or the Contact buttons, outside the box shown. */
  readonly outside: readonly string[];
  /** How the frame is drawn, for a failure to say. */
  readonly transform: string;
  /** The smallest of the Contact buttons as drawn; none without them (#1725). */
  readonly buttons: number | null;
};

/**
 * The preview on `device` as drawn, once the kind chosen last is drawn in it (its frame no longer
 * holds the document marked before choosing it); none until then.
 */
function drawnPreview(page: Page, device: string): Promise<Drawn | null> {
  return page.evaluate((label) => {
    const frame = document.querySelector(`section[aria-label="${label}"] iframe`);
    if (!(frame instanceof HTMLIFrameElement)) return null;
    const inside = frame.contentDocument;
    const box = frame.parentElement?.getBoundingClientRect();
    if (inside === null || box === undefined || inside.readyState !== "complete") return null;
    if ((inside as unknown as { wfShown?: true }).wfShown === true) return null;
    const view = frame.getBoundingClientRect();
    const scale = view.width / frame.offsetWidth;
    let text: number | null = null;
    let rule: number | null = null;
    let buttons: number | null = null;
    const outside: string[] = [];
    for (const element of inside.body.querySelectorAll("*")) {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (rect.width === 0 && rect.height === 0) continue;
      if (style.visibility === "hidden") continue;
      const words = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
      );
      if (words)
        text = Math.min(text ?? Number.POSITIVE_INFINITY, parseFloat(style.fontSize) * scale);
      if (element.tagName === "HR") rule = rect.height * scale;
      if (element.classList.contains("site-contact-button")) {
        buttons = Math.min(buttons ?? Number.POSITIVE_INFINITY, rect.height * scale);
      }
      const placed =
        ["fixed", "sticky"].includes(style.position) ||
        (element.tagName === "NAV" && element.closest("[class*=contact]") !== null);
      const shown = {
        left: view.left + rect.left * scale,
        top: view.top + rect.top * scale,
        right: view.left + rect.right * scale,
        bottom: view.top + rect.bottom * scale,
      };
      if (
        placed &&
        (shown.left < box.left - 1 ||
          shown.top < box.top - 1 ||
          shown.right > box.right + 1 ||
          shown.bottom > box.bottom + 1)
      ) {
        outside.push(`${element.tagName.toLowerCase()}.${element.className}`);
      }
    }
    return { height: box.height, text, rule, outside, transform: frame.style.transform, buttons };
  }, `Preview on ${device}`);
}

/** Marks the document shown on `device`, so {@link drawnPreview} waits for the next one. */
function markShown(page: Page, device: string): Promise<void> {
  return page.evaluate((label) => {
    const frame = document.querySelector(`section[aria-label="${label}"] iframe`);
    const inside = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
    if (inside !== null) (inside as unknown as { wfShown?: true }).wfShown = true;
  }, `Preview on ${device}`);
}

test.describe(() => {
  // About forty kinds, on two devices, each drawn in turn: set before the fixture's launch, which
  // then adds its own time, as a test's own setTimeout after the launch wouldn't (launch.ts).
  test.describe.configure({ timeout: timeForRun(3 * 60_000) });

  for (const size of [
    { width: 960, height: 600 },
    { width: 1366, height: 768 },
  ]) {
    test(`every kind's preview in Sections and elements is big enough to see at ${size.width} × ${size.height}, at its own size for an element (#1712)`, async ({
      app,
      page,
    }) => {
      await openTheme(page);
      await sizeWindow(app, page, size);
      await chooseFromMenu(app, page, "Site", "Theme Studio…");
      const studio = page.getByRole("dialog", { name: "Theme Studio" });
      await studio.getByRole("tab", { name: "Sections and elements", exact: true }).click();
      const kinds = studio.getByRole("combobox", { name: "Section or element to style" });
      // Each kind, with whether it's a section (drawn as a page, scaled) or an element.
      const all = await kinds.evaluate((select) =>
        [...(select as HTMLSelectElement).options].map((option) => ({
          type: option.value,
          section: option.closest("optgroup")?.label === "Sections",
        })),
      );
      expect(all.map(({ type }) => type)).toEqual(
        expect.arrayContaining(["Button", "Heading", "Icon", "Divider", "ContactButtons"]),
      );
      for (const device of ["Desktop", "Mobile"]) {
        // One device at a time in a short window, with a switch between them.
        const toggle = studio.getByRole("radio", { name: device, exact: true });
        if ((await toggle.count()) > 0) await toggle.click();
        for (const { type, section } of all) {
          // The kind shown when Sections and elements opens is drawn already.
          if ((await kinds.inputValue()) !== type) await markShown(page, device);
          await kinds.selectOption({ value: type });
          const where = `${type} on ${device} at ${size.width} × ${size.height}`;
          await expect
            .poll(
              async () => {
                const drawn = await drawnPreview(page, device);
                if (drawn === null) return "not drawn yet";
                if (drawn.height < 48) return `${drawn.height} px tall`;
                // A section shows a page's layout, scaled; an element is drawn at its own size, its
                // text at least 11 px once scaled down (rounding aside).
                if (!section && drawn.text !== null && drawn.text < 10.99)
                  return `text ${drawn.text} px (${drawn.transform})`;
                if (type === "Divider" && (drawn.rule ?? 0) <= 0) return "no rule";
                // They float at their own size on a site, so they're drawn so here (#1725).
                if (type === "ContactButtons" && (drawn.buttons ?? 0) < 32) {
                  return `buttons ${drawn.buttons} px`;
                }
                if (drawn.outside.length > 0) return `outside: ${drawn.outside.join(", ")}`;
                return "fits";
              },
              { message: where, timeout: OPEN_WAIT },
            )
            .toBe("fits");
        }
      }
    });
  }
});
