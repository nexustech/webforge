import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { dontPublish } from "./dont-publish.js";
import { below, boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import { narrowestColumn, openBothColumns, scrollingSideways, sizeWindow } from "./fits.js";
import { exportFromEditor, readSite, stubFileDialogs } from "./sites.js";
import { expect, type SiteFile, test } from "./test.js";

// An FAQ on the canvas, where each question is inside Puck's wrapper: which question starts open
// (#1542) and which are numbered (#1610) follow the questions a visitor would see, as the export
// has them (export/faq.spec.ts), and each setting is one step.

const QUESTIONS = ["Open on Sunday?", "Any parking?", "Do you deliver?"];

/** A site whose home page holds `node` alone. */
const siteOf = (name: string, node: NodeDoc): SiteFile => ({
  name,
  build: (doc) => {
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [node];
  },
});

const site = (props: Readonly<Record<string, unknown>>): SiteFile =>
  siteOf(
    "Questions",
    testNode("Faq", "faq", {
      title: "Questions",
      items: QUESTIONS.map((question, index) =>
        testNode("FaqItem", `q${index + 1}`, { question, answer: "<p>Yes, every week.</p>" }),
      ),
      ...props,
    }),
  );

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
});

const canvas = () => editor(page).canvas;
const panel = () => editor(page).right;
const items = () => canvas().locator(".site-faq-item");
const selectFaq = () => selectSection(page, canvas().locator(".site-faq"), "FAQ");

/** Each of `list` in order, with whether it's open: "Any parking? open". */
const openIn = (list: Locator) =>
  list.evaluateAll((all) =>
    all.map(
      (item) =>
        `${item.querySelector("summary")?.textContent?.trim()}${item.hasAttribute("open") ? " open" : ""}`,
    ),
  );
const open = () => openIn(items());

/** Each question's number in order, as the page counts it, or none. */
const numbers = () =>
  canvas()
    .locator(".site-faq-number")
    .evaluateAll((all) => {
      let count = 0;
      return all.map((number) => {
        const style = getComputedStyle(number);
        if (style.counterIncrement === "none") return `none, ${style.visibility}`;
        count += 1;
        return `${count}, ${style.visibility}`;
      });
    });

test.describe(() => {
  test.use({ siteFile: site({ openFirst: "first", numbered: true }) });

  test("opens the first question a visitor sees, however they're moved, and numbers them", async () => {
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);
    await expect.poll(numbers).toEqual(["1, visible", "2, visible", "3, visible"]);

    await selectFaq();
    const list = panel().getByRole("group", { name: "Questions" });
    await list.getByRole("button", { name: "Move “Open on Sunday?” down" }).click();
    await expect.poll(open).toEqual(["Any parking? open", "Open on Sunday?", "Do you deliver?"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    // Layers names each "Question": the first of them.
    await dontPublish(page, "Question");
    await expect.poll(open).toEqual(["Open on Sunday?", "Any parking? open", "Do you deliver?"]);
    await expect.poll(numbers).toEqual(["none, hidden", "1, visible", "2, visible"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    await selectFaq();
    await list.getByRole("button", { name: "Delete “Open on Sunday?”" }).click();
    await expect.poll(open).toEqual(["Any parking? open", "Do you deliver?"]);
  });

  test("leaves each question open or closed as it's clicked, typed in and undone", async () => {
    const start = ["Open on Sunday? open", "Any parking?", "Do you deliver?"];
    await expect.poll(open).toEqual(start);
    for (const nth of [0, 1]) {
      const summary = items().nth(nth).locator("summary");
      const box = await boxOf(summary, "the question");
      // Beside its words, which selects it, and on them, which edits them.
      for (const x of [box.width - 12, 60]) {
        await clickOnCanvas(summary, { position: { x, y: box.height / 2 } });
        await expect(panel().getByRole("heading", { name: "Question", exact: true })).toBeVisible();
        expect(await open()).toEqual(start);
      }
    }

    // Space opens a question that has the focus, but not one whose words are being typed.
    await canvas().getByText("Any parking?").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" For a van?", { delay: 20 });
    const typed = ["Open on Sunday? open", "Any parking? For a van?", "Do you deliver?"];
    await expect.poll(open).toEqual(typed);

    // The answer of the open one, on the page.
    const answer = items().first().locator(RICH_TEXT);
    await items().first().getByText("Yes, every week.").click();
    await answer.click();
    await expect(answer).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.type(" Until noon.", { delay: 20 });
    await expect(answer).toHaveText("Yes, every week. Until noon.");
    expect(await open()).toEqual(typed);
    await selectFaq();

    await page.keyboard.press("ControlOrMeta+z");
    await expect(answer).toHaveText("Yes, every week.");
    expect(await open()).toEqual(typed);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(start);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(open).toEqual(typed);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(answer).toHaveText("Yes, every week. Until noon.");
    expect(await open()).toEqual(typed);
  });
});

test.describe(() => {
  test.use({
    siteFile: siteOf(
      "One open",
      testNode("Section", "section", {
        content: [
          testNode("Heading", "heading", { text: "Before you order" }),
          testNode("Accordion", "accordion", {
            oneOpen: true,
            openFirst: "first",
            items: ["Allergies", "Delivery", "Collection", "Payment"].map((title, index) =>
              testNode("AccordionItem", `a${index}`, { title, text: "<p>Ask us.</p>" }),
            ),
          }),
        ],
      }),
    ),
  });

  test("keeps an Accordion's first item open as the open one is dragged, with one open at a time", async () => {
    // A drag leaves a copy of the item in its place, and a browser closes one of two open items
    // of the same set.
    const accordion = canvas().locator(".site-accordion-item");
    const shown = () => openIn(accordion);
    const start = ["Allergies open", "Delivery", "Collection", "Payment"];
    await expect.poll(shown).toEqual(start);
    await drag(page, accordion.first().locator("summary"), () => below(accordion.last(), -3), 0.8);
    const moved = ["Delivery open", "Collection", "Payment", "Allergies"];
    await expect.poll(shown).toEqual(moved);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(shown).toEqual(start);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(shown).toEqual(moved);
  });

  test("keeps an Accordion's first item open as two others are deleted at once", async () => {
    const accordion = canvas().locator(".site-accordion-item");
    const heading = (title: string) => accordion.locator("summary").filter({ hasText: title });
    await expect.poll(() => openIn(accordion)).toHaveLength(4);
    await clickOnCanvas(heading("Collection"));
    await clickOnCanvas(heading("Payment"), { modifiers: ["ControlOrMeta"] });
    await expect(panel().getByText("2 elements selected")).toBeVisible();
    await page.keyboard.press("Delete");
    await expect.poll(() => openIn(accordion)).toEqual(["Allergies open", "Delivery"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(() => openIn(accordion))
      .toEqual(["Allergies open", "Delivery", "Collection", "Payment"]);
  });
});

test.describe(() => {
  test.use({ siteFile: site({}) });

  test("changes how the questions look in the Style tab, one step each", async () => {
    await selectFaq();
    await panel().getByRole("tab", { name: "Style", exact: true }).click();
    const setting = (name: string) => panel().getByLabel(name, { exact: true });
    const header = () => canvas().locator(".site-faq :is(h1, h2)").first();

    // It says what to do first while there's no room, and works once there is (#1607).
    const place = setting("Title place");
    await expect(place).toBeDisabled();
    await expect(panel()).toContainText("set Content width to Wide or Full first");
    await setting("Content width").selectOption("wide");
    await expect(place).toBeEnabled();
    await place.selectOption("beside");
    await expect
      .poll(
        async () =>
          (await boxOf(items().first(), "a question")).x - (await boxOf(header(), "the title")).x,
      )
      .toBeGreaterThan(100);

    await setting("Question style").selectOption("lines");
    await expect(items().first()).toHaveCSS("border-radius", "0px");
    // Puck's wrapper round each question has its line, and nothing draws one twice.
    const borders = await items().evaluateAll((all) =>
      all.map((item) => {
        const { borderTopWidth, borderBottomWidth } = getComputedStyle(item.parentElement ?? item);
        return [borderTopWidth, borderBottomWidth].map((side) => Number.parseFloat(side) > 0);
      }),
    );
    expect(borders).toEqual([
      [true, true],
      [false, true],
      [false, true],
    ]);

    await setting("Icon").selectOption("plus");
    await expect(items().first().locator("summary svg").first()).toBeVisible();
    await setting("Numbered questions").click();
    await expect.poll(numbers).toEqual(["1, visible", "2, visible", "3, visible"]);
    await setting("Question open at first").selectOption("first");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    await editor(page).left.getByRole("tab", { name: "Undo History", exact: true }).click();
    await expect(editor(page).undoSteps).toHaveText([
      "Changed FAQ question open at first",
      "Changed FAQ numbered questions",
      "Changed FAQ icon",
      "Changed FAQ question style",
      "Changed FAQ title place",
      "Changed FAQ content width",
      "Opened page",
    ]);

    // Nothing opens where every answer shows (#1542).
    await setting("Layout").selectOption("open");
    await expect(setting("Icon")).toHaveCount(0);
    await expect(setting("Question open at first")).toHaveCount(0);
  });
});

// A closed answer can't be opened with the mouse on the canvas, so the Edit panel has it (#3043).

/** The FAQ's and the Accordion's items: how each is found, and what the Edit panel calls its text. */
const FOLDED = [
  { item: ".site-faq-item", field: "Answer", title: "Question", step: "Edited Question answer" },
  {
    item: ".site-accordion-item",
    field: "Text",
    title: "Title",
    step: "Edited Accordion item text",
  },
] as const;

/** Clicks the title of `item`: on its words, or beside them. */
async function clickTitle(item: Locator, where: "on" | "beside"): Promise<void> {
  const summary = item.locator("summary");
  await summary.scrollIntoViewIfNeeded();
  const box = await boxOf(summary, "the title");
  // Short of the arrow at its end.
  const x = where === "on" ? 40 : box.width - 60;
  await clickOnCanvas(summary, { position: { x, y: box.height / 2 } });
}

const field = (name: string) => panel().getByRole("textbox", { name, exact: true });

/** Types `words` at the end of the text in the panel's field `name`, clicked first. */
async function typeInField(name: string, words: string): Promise<void> {
  await field(name).click();
  await placeCaret(field(name), "end");
  await page.keyboard.type(words);
}

test.describe(() => {
  test.use({
    siteFile: {
      name: "Folded",
      build: (doc) => {
        const home = doc.pages[doc.homePageId];
        if (home === undefined) throw new Error("no home page");
        home.doc.content = [
          testNode("Faq", "faq", {
            title: "Questions",
            openFirst: "first",
            items: QUESTIONS.map((question, index) =>
              testNode("FaqItem", `q${index}`, { question, answer: "<p>Ask us.</p>" }),
            ),
          }),
          testNode("Section", "section", {
            content: [
              testNode("Accordion", "accordion", {
                oneOpen: true,
                openFirst: "first",
                items: ["Allergies", "Delivery", "Payment"].map((title, index) =>
                  testNode("AccordionItem", `a${index}`, { title, text: "<p>Ask us.</p>" }),
                ),
              }),
            ],
          }),
        ];
      },
    },
  });

  test("changes a closed answer with the mouse and the Edit panel, and exports it", async ({
    app,
    folder,
  }) => {
    test.slow();
    await editor(page).left.getByRole("tab", { name: "Undo History", exact: true }).click();
    for (const { item, field: name, title, step } of FOLDED) {
      const list = canvas().locator(item);
      const second = list.nth(1);
      const start = await openIn(list);
      expect(start.map((each) => each.endsWith(" open"))).toEqual([true, false, false]);

      // On its words and beside them: the field shows, straight under its title, with no scrolling.
      for (const where of ["on", "beside"] as const) {
        await clickTitle(list.nth(2), where);
        await clickTitle(second, where);
        await expect(field(name)).toHaveText("Ask us.");
        await expect(field(name)).toBeInViewport({ ratio: 1 });
        const above = await boxOf(panel().getByLabel(title, { exact: true }), title);
        expect((await boxOf(field(name), name)).y).toBeGreaterThan(above.y);
        expect(await openIn(list)).toEqual(start);
      }

      await typeInField(name, " Any day");
      await page.keyboard.press("ControlOrMeta+a");
      await panel().getByRole("button", { name: "Bold" }).click();
      await panel().getByRole("button", { name: "Link…", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Link" });
      await dialog.getByRole("radio", { name: "Web address" }).click();
      await dialog.getByRole("textbox", { name: "Web address" }).fill("example.com");
      await dialog.getByRole("button", { name: "Save" }).click();
      const linked = second.getByRole("link", { name: "Ask us. Any day", includeHidden: true });
      await expect(linked).toHaveAttribute("href", "https://example.com");
      await expect(second.locator("strong")).toHaveText("Ask us. Any day");
      expect(await openIn(list)).toEqual(start);

      // One step for all of it.
      await expect(editor(page).undoSteps.first()).toHaveText(step);
      await field(name).click();
      await page.keyboard.press("ControlOrMeta+z");
      await expect(field(name)).toHaveText("Ask us.");
      await expect(second.locator(RICH_TEXT)).toHaveText("Ask us.");
      await expect(linked).toHaveCount(0);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect(field(name)).toHaveText("Ask us. Any day");
      expect(await openIn(list)).toEqual(start);
    }

    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    await exportFromEditor(page, 30_000);
    const html = readFileSync(join(exported, "index.html"), "utf8");
    expect(
      html.match(/<a [^>]*href="https:\/\/example\.com"[^>]*>\s*<strong>\s*Ask us\. Any day/g),
    ).toHaveLength(2);
  });

  test("keeps the canvas and the field in step, and an item opened by hand open", async () => {
    test.slow();
    await editor(page).left.getByRole("tab", { name: "Undo History", exact: true }).click();
    for (const { item, field: name, step } of FOLDED) {
      const list = canvas().locator(item);
      const onCanvas = list.nth(1).locator(RICH_TEXT);
      await clickTitle(list.nth(1), "beside");
      await expect(field(name)).toHaveText("Ask us.");
      await list.nth(1).locator("summary").focus();
      await page.keyboard.press("Space");
      const opened = await openIn(list);
      expect(opened[1]).toMatch(/ open$/);
      // One open at a time closes the Accordion's first; the FAQ's stays.
      expect(opened[0]?.endsWith(" open")).toBe(name === "Answer");

      await list.nth(1).getByText("Ask us.").click();
      await onCanvas.click();
      await expect(onCanvas).toBeFocused();
      await placeCaret(onCanvas, "end");
      await page.keyboard.type(" One.");
      // Straight on into the field: the canvas's last letters come too.
      await typeInField(name, " Two.");
      await expect(onCanvas).toHaveText("Ask us. One. Two.");
      await expect(field(name)).toHaveText("Ask us. One. Two.");
      await expect(field(name)).toBeFocused();
      expect(await openIn(list)).toEqual(opened);

      await onCanvas.getByText("Ask us.").click();
      await onCanvas.click();
      await expect(onCanvas).toBeFocused();
      await placeCaret(onCanvas, "end");
      await page.keyboard.type(" Three.");
      await expect(field(name)).toHaveText("Ask us. One. Two. Three.");
      await expect(onCanvas).toBeFocused();
      expect(await openIn(list)).toEqual(opened);
      const steps = await editor(page).undoSteps.allTextContents();
      expect(steps.filter((each) => each === step)).toHaveLength(3);
    }
  });

  test("shows Find and Replace's words in the field as they change", async () => {
    await clickTitle(items().nth(1), "beside");
    await expect(field("Answer")).toHaveText("Ask us.");
    await page.keyboard.press("ControlOrMeta+F");
    const { drawer } = editor(page);
    await drawer.getByRole("searchbox", { name: "Find" }).fill("Ask us");
    await drawer.getByRole("textbox", { name: "Replace with" }).fill("Ring us");
    await drawer.getByRole("button", { name: "Replace All" }).click();
    await expect(field("Answer")).toHaveText("Ring us.");
    await typeInField("Answer", " Today.");
    await expect(items().nth(1).locator(RICH_TEXT)).toHaveText("Ring us. Today.");
  });

  test("has the field for a question that's new, not published or hidden while editing", async () => {
    await selectFaq();
    await panel().getByRole("button", { name: "Add Question" }).click();
    await expect(items()).toHaveCount(4);
    await clickTitle(items().nth(3), "beside");
    await typeInField("Answer", " New.");
    await expect(items().nth(3).locator(RICH_TEXT)).toContainText("New.");

    // Layers names each "Question": the first of them.
    await dontPublish(page, "Question");
    await clickTitle(items().first(), "beside");
    await typeInField("Answer", " Later.");
    await expect(items().first().locator(RICH_TEXT)).toHaveText("Ask us. Later.");

    const tree = editor(page).left.getByRole("tree", { name: "Layers" });
    await tree
      .getByRole("button", { name: "Not published. Choose whether Question shows…" })
      .click();
    await page.getByRole("menuitemradio", { name: "Hide While Editing" }).click();
    await expect(items()).toHaveCount(3);
    await typeInField("Answer", " Hidden.");
    await expect
      .poll(async () => JSON.stringify(await readSite(page)))
      .toContain("Ask us. Later. Hidden.");
  });

  test("fits a question and an Accordion item in the Edit panel at its narrowest", async ({
    app,
  }) => {
    test.slow();
    // As it first opens in the smallest window, the whole field shows with nothing scrolled.
    await sizeWindow(app, page, { width: 960, height: 600 });
    for (const { item, field: name } of FOLDED) {
      await clickTitle(canvas().locator(item).nth(1), "beside");
      await expect(field(name), name).toBeInViewport({ ratio: 1 });
    }
    for (const [width, height] of [
      [960, 600],
      [1366, 768],
    ] as const) {
      for (const zoom of [1, 1.25, 1.5]) {
        await sizeWindow(app, page, { width, height, zoom });
        await openBothColumns(page);
        await narrowestColumn(page, "right");
        for (const { item, field: name } of FOLDED) {
          const at = `${name}, ${width} × ${height}, text at ${zoom * 100}%`;
          await clickTitle(canvas().locator(item).nth(1), "beside");
          await expect(field(name), at).toBeVisible();
          expect(await scrollingSideways(panel()), at).toEqual([]);
        }
      }
    }
  });
});

test.describe(() => {
  // As long as the canvas lets one get: over the most the field takes.
  const LONG = "Bread and cakes. ".repeat(1200);
  test.use({
    siteFile: siteOf(
      "Long",
      testNode("Faq", "faq", {
        items: [testNode("FaqItem", "q1", { question: "Parking?", answer: `<p>${LONG}Rolls</p>` })],
      }),
    ),
  });

  test("shortens an answer longer than the field takes, a letter at a time", async () => {
    // Quarantined on Windows (#3094): Backspace once took a letter from the middle of the answer
    // instead of its end, its cause unknown.
    test.fixme(
      process.platform === "win32",
      "#3094: Backspace took a letter from the middle on Windows",
    );

    await clickTitle(items().first(), "beside");
    await field("Answer").click();
    await placeCaret(field("Answer"), "end");
    for (const end of ["Roll", "Rol", "Ro"]) {
      await page.keyboard.press("Backspace");
      await expect(items().first().locator(RICH_TEXT)).toHaveText(new RegExp(`cakes\\. ${end}$`));
    }
  });
});
