import type { Page } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { dontPublish } from "./dont-publish.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, type SiteFile, test } from "./test.js";

// An FAQ on the canvas, where each question is inside Puck's wrapper: which question starts open
// (#1542) and which are numbered (#1610) follow the questions a visitor would see, as the export
// has them (export/faq.spec.ts), and each setting is one step.

const QUESTIONS = ["Open on Sunday?", "Any parking?", "Do you deliver?"];

const site = (props: Readonly<Record<string, unknown>>): SiteFile => ({
  name: "Questions",
  build: (doc) => {
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      testNode("Faq", "faq", {
        title: "Questions",
        items: QUESTIONS.map((question, index) =>
          testNode("FaqItem", `q${index + 1}`, { question, answer: "<p>Yes, every week.</p>" }),
        ),
        ...props,
      }),
    ];
  },
});

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
});

const canvas = () => editor(page).canvas;
const panel = () => editor(page).right;
const items = () => canvas().locator(".site-faq-item");
const selectFaq = () => selectSection(page, canvas().locator(".site-faq"), "FAQ");

/** Each question in order, with whether it's open: "Any parking? open". */
const open = () =>
  items().evaluateAll((all) =>
    all.map(
      (item) =>
        `${item.querySelector("summary")?.textContent?.trim()}${item.hasAttribute("open") ? " open" : ""}`,
    ),
  );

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

    await dontPublish(page, "Open on Sunday?");
    await expect.poll(open).toEqual(["Open on Sunday?", "Any parking? open", "Do you deliver?"]);
    await expect.poll(numbers).toEqual(["none, hidden", "1, visible", "2, visible"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    await selectFaq();
    await list.getByRole("button", { name: "Delete “Open on Sunday?”" }).click();
    await expect.poll(open).toEqual(["Any parking? open", "Do you deliver?"]);
  });

  test("leaves the first question closed once it's closed by hand, as its text is typed", async () => {
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);
    const first = items().first();
    // The summary's own space, past its words.
    const box = await first.locator("summary").boundingBox();
    if (box === null) throw new Error("no first question");
    await clickOnCanvas(first.locator("summary"), {
      position: { x: box.width - 12, y: box.height / 2 },
    });
    await expect(first).not.toHaveAttribute("open");

    await canvas().getByText("Open on Sunday?").dblclick();
    await page.keyboard.press("End");
    await page.keyboard.type(" Or Monday?", { delay: 5 });
    await expect(first.locator("summary")).toHaveText("Open on Sunday? Or Monday?");
    await expect(first).not.toHaveAttribute("open");
  });
});

test.describe(() => {
  test.use({ siteFile: site({}) });

  test("changes how the questions look in the Style tab, one step each", async () => {
    await selectFaq();
    await panel().getByRole("tab", { name: "Style", exact: true }).click();
    const setting = (name: string) => panel().getByLabel(name, { exact: true });
    const header = () => canvas().locator(".site-faq :is(h1, h2)").first();
    const left = async (target: ReturnType<typeof header>) => (await target.boundingBox())?.x ?? 0;

    // It says what to do first while there's no room, and works once there is (#1607).
    const place = setting("Title place");
    await expect(place).toBeDisabled();
    await expect(panel()).toContainText("set Content width to Wide or Full first");
    await setting("Content width").selectOption("wide");
    await expect(place).toBeEnabled();
    await place.selectOption("beside");
    await expect
      .poll(async () => (await left(items().first())) - (await left(header())))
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
    await setting("Question open at first").selectOption("first");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    await editor(page).left.getByRole("tab", { name: "Undo History", exact: true }).click();
    await expect(editor(page).undoSteps).toHaveText([
      "Changed FAQ question open at first",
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
