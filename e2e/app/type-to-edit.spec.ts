import type { Locator, Page } from "@playwright/test";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { inputMethod } from "./input-method.js";
import { CANVAS_FRAME } from "./selectors.js";
import { expect, test } from "./test.js";

// Click text and type (LF-17, #1178, the UX/UI review's F6): with an element selected whose own
// content is text, typing a character starts editing it with that character, a second click on its
// text places the caret there, and Enter in Layers edits it too. Single-key shortcuts still work on
// an element with no text of its own.

let page: Page;

// The fixture's window, its app launched and closed for each test (test.ts).
test.beforeEach(async ({ page: window }) => {
  page = window;
  await expect(canvas().locator("h1")).toHaveText("Welcome to our business");
  // A Hero after the starter page's Section: its heading is its own text.
  await left().getByRole("tab", { name: "Add", exact: true }).click();
  await left().getByRole("tab", { name: "Sections" }).click();
  await left()
    .getByRole("list", { name: "All sections" })
    .getByRole("button", { name: "Hero" })
    .click();
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand");
  // The section's preview card must not open over the canvas, where it would take the next click
  // (#2219). Two things open it, each after a delay: the pointer resting on the Hero's button, and
  // the keyboard's focus on it (Radix's trigger, 400 ms on). So the pointer leaves the list, which
  // ends the first's wait, and the focus leaves whatever has it, which ends the second's; the
  // click lands on Puck's handle over the button, so here the focus is still on the Sections tab.
  // With neither waiting, the card is closed and stays so.
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(page.locator('[data-slot="hover-card-content"]')).toHaveCount(0);
});

const canvas = () => page.frameLocator(CANVAS_FRAME);
const left = () => editor(page).left;
const right = () => editor(page).right;
const heroHeading = () => canvas().locator(".site-hero h1, .site-hero h2").first();
const steps = () => editor(page).undoSteps;
const sheet = () => page.getByRole("dialog", { name: "Keyboard Shortcuts" });
/** The selected element's bar on the canvas (Puck's action bar). */
const actionBar = () => canvas().locator('[class*="_ActionBar_"]').first();

/**
 * Selects the Hero by a click on its own space, away from its text: nothing takes typing yet. The
 * click checks the point is the canvas's and still ({@link clickOnCanvas}): a forced click on what
 * covers it (the Add panel's preview card, #2219) leaves the keyboard's focus in the editor, where
 * a typed `?` opens the shortcut sheet. Adding the Hero already selected it, so the panel's heading
 * says nothing of the click: the canvas frame's focus does.
 */
async function selectHeroAwayFromText() {
  await clickOnCanvas(canvas().locator(".site-hero"), { position: { x: 8, y: 8 } });
  await expect
    .poll(
      () =>
        page.evaluate((frame) => {
          const active = document.activeElement;
          if (active === document.querySelector(frame)) return "the canvas frame";
          if (active === null) return "nothing";
          // What has it instead, so a failure says (#20).
          const classes = active.getAttribute("class");
          return `${active.tagName.toLowerCase()}${classes === null ? "" : ` (${classes})`}`;
        }, CANVAS_FRAME),
      { message: "the canvas frame has the keyboard's focus" },
    )
    .toBe("the canvas frame");
  await expect(right().getByRole("heading", { name: "Hero", exact: true })).toBeVisible();
  // The canvas has drawn the selection, as someone sees it before typing.
  await expect(actionBar()).toBeVisible();
  await expect
    .poll(() =>
      canvas()
        .locator("body")
        .evaluate(
          (body) =>
            (body.ownerDocument.activeElement as HTMLElement | null)?.isContentEditable === true,
        ),
    )
    .toBe(false);
}

/** Where the canvas's focus is: "in the heading" when it's in the Hero's, or else the element. */
const canvasFocus = () =>
  heroHeading().evaluate((heading) => {
    const active = heading.ownerDocument.activeElement;
    if (heading.contains(active)) return "in the heading";
    if (active === null) return "nowhere";
    const classes = active.getAttribute("class");
    return `on ${active.tagName.toLowerCase()}${classes === null ? "" : ` (${classes})`}`;
  });

test("types a letter into the selected element's text, as one undo step", async () => {
  await left().getByRole("tab", { name: "Undo History" }).click();
  const before = await steps().count();
  await selectHeroAwayFromText();

  await page.keyboard.type("!", { delay: 20 });
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand!");
  await page.keyboard.type(" Daily", { delay: 20 });
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand! Daily");
  await page.keyboard.press("Escape");

  // Once something else is selected, the typing is one step, as typing's always is (D1). Not
  // before: while the Hero stays selected, typing after a pause of a second or more is undone
  // chunk by chunk, as on a slow runner between the first character and the rest.
  await clickOnCanvas(canvas().locator(".site-section").first(), { position: { x: 8, y: 8 } });
  await expect(right().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
  await expect(steps()).toHaveCount(before + 1);
  await expect(steps().first()).toHaveText("Edited Hero title");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand");
});

test("types ? into selected text, and keeps ? for the shortcuts on a Section", async () => {
  await selectHeroAwayFromText();
  await page.keyboard.press("Shift+Slash");
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand?");
  await expect(sheet()).toBeHidden();
  await page.keyboard.press("Escape");

  // The starter page's Section has no text of its own: its Heading and Text are inside it.
  await clickOnCanvas(canvas().locator(".site-section").first(), { position: { x: 8, y: 8 } });
  await expect(right().getByRole("heading", { name: "Section", exact: true })).toBeVisible();
  await expect(actionBar()).toBeVisible();
  await page.keyboard.press("Shift+Slash");
  await expect(sheet()).toBeVisible();
});

test("types into a selected Text's rich text, chosen from the keyboard", async () => {
  await left().getByRole("tab", { name: "Undo History" }).click();
  const before = await steps().count();
  // The starter Section, then its first element (the Heading) and the one beside it (the Text).
  await clickOnCanvas(canvas().locator(".site-section").first(), { position: { x: 8, y: 8 } });
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  await page.keyboard.press("ControlOrMeta+ArrowRight");
  await expect(right().getByRole("heading", { name: "Text", exact: true })).toBeVisible();

  await page.keyboard.type(" Open daily.", { delay: 20 });
  // A space starts nothing: the text starts with the O.
  await expect(canvas().locator(".site-text")).toHaveText(
    "Tell visitors what you do and why they will love it.Open daily.",
  );
  await page.keyboard.press("Escape");

  // Once something else is selected, the typing is one step, as in the letter's test above: while
  // the Text stays selected, a slow runner's pause mid-typing undoes it chunk by chunk.
  await clickOnCanvas(canvas().locator(".site-hero"), { position: { x: 8, y: 8 } });
  await expect(right().getByRole("heading", { name: "Hero", exact: true })).toBeVisible();
  await expect(steps()).toHaveCount(before + 1);
  await expect(steps().first()).toHaveText("Edited Text text");
});

test("starts editing with an input method's composition, as with a letter", async () => {
  await selectHeroAwayFromText();
  // As Japanese input does: the first key reports "Process", then the composition goes on in
  // what has the focus, and is committed.
  const method = await inputMethod(page);
  await method.key();
  await method.compose("に");
  await method.commit("日本");
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand日本");
});

test("places the caret with a second click on the selected element's text", async () => {
  await selectHeroAwayFromText();
  await heroHeading().click();
  await expect.poll(canvasFocus).toBe("in the heading");
  // To the end of the whole text: End alone goes to the end of its line, and the heading wraps
  // onto two lines with Windows' fonts.
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await page.keyboard.type("!", { delay: 20 });
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand!");
});

test("edits the selected layer's text with Enter in Layers", async () => {
  await left().getByRole("tab", { name: "Layers" }).click();
  const hero = left()
    .getByRole("tree", { name: "Layers" })
    .getByRole("treeitem", { name: /^Hero/ });
  await hero.click();
  await expect(hero).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("Enter");
  await expect.poll(canvasFocus).toBe("in the heading");
  await page.keyboard.type("!", { delay: 20 });
  await expect(heroHeading()).toHaveText("Fresh ideas, made by hand!");
});

test("a title's lines stay even as it's typed, and the caret stays after the last letter (#1923)", async () => {
  const title = "Slow sourdough and small cakes baked every morning in the old mill by the river";
  await heroHeading().dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(title);
  await expect(heroHeading()).toHaveText(title);
  const drawn = await heroHeading().evaluate((heading) => {
    const words = heading.ownerDocument
      .createTreeWalker(heading, NodeFilter.SHOW_TEXT)
      .nextNode() as Text;
    const caret = heading.ownerDocument.getSelection()?.focusOffset;
    const range = heading.ownerDocument.createRange();
    range.selectNodeContents(words);
    /** The shortest line's share of the longest. */
    const evenness = () => {
      const widths: number[] = [];
      let last = Number.NEGATIVE_INFINITY;
      for (const { top, width } of range.getClientRects()) {
        // A line's last space is a box of its own.
        if (top > last + 5) widths.push(width);
        last = Math.max(last, top);
      }
      return Math.min(...widths) / Math.max(...widths);
    };
    // At many widths, as the last line can be a long one by chance; and as it'd be without the rule.
    // Not the narrowest, where it has more lines than a browser evens out.
    const sizes = [];
    for (let width = 400; width <= 800; width += 20) {
      (heading as HTMLElement).style.width = `${width}px`;
      (heading as HTMLElement).style.removeProperty("text-wrap-style");
      const even = evenness();
      (heading as HTMLElement).style.setProperty("text-wrap-style", "auto");
      sizes.push({ even, before: evenness() });
    }
    return { sizes, caret, letters: words.data.length };
  });
  expect(drawn.caret).toBe(drawn.letters);
  // All of them together: without the rule the two are the same.
  const total = (of: "even" | "before") => drawn.sizes.reduce((sum, size) => sum + size[of], 0);
  expect(total("even")).toBeGreaterThan(total("before") + 0.5);
});

/** Which letter each line of `text` starts with. */
const lineStarts = (text: Locator) =>
  text.evaluate((element) => {
    const range = element.ownerDocument.createRange();
    const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const starts: number[] = [];
    let line = Number.NEGATIVE_INFINITY;
    let count = 0;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let at = 0; at < (node.textContent ?? "").length; at += 1, count += 1) {
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const { top, width } = range.getBoundingClientRect();
        if (width === 0) continue;
        if (top > line + 5) starts.push(count);
        line = Math.max(line, top);
      }
    }
    return starts;
  });

test("an input method's words stay at the caret as a title's lines move (#1923)", async () => {
  const title = "Slow sourdough and small cakes baked every morning in the old mill";
  await heroHeading().dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(title);
  await expect(heroHeading()).toHaveText(title);
  const before = await lineStarts(heroHeading());
  expect(before.length).toBeGreaterThan(1);

  const method = await inputMethod(page);
  await method.key();
  const words = "にほんのふるいすいしゃごや";
  let moved = 0;
  for (let length = 1; length <= words.length; length += 1) {
    await method.compose(words.slice(0, length));
    await expect(heroHeading()).toHaveText(title + words.slice(0, length));
    const now = await lineStarts(heroHeading());
    if (before.some((start, line) => now[line] !== start)) moved += 1;
    // The list of suggestions opens at the caret, which is after the last letter composed.
    const gap = await heroHeading().evaluate((heading) => {
      const selection = heading.ownerDocument.getSelection();
      const node = selection?.focusNode;
      if (!(node instanceof Text || node?.nodeType === 3) || selection === null)
        throw new Error("The caret isn't in the words");
      const range = heading.ownerDocument.createRange();
      const end = selection.focusOffset;
      range.setStart(node, end - 1);
      range.setEnd(node, end);
      const letter = range.getBoundingClientRect();
      range.setStart(node, end);
      const caret = range.getBoundingClientRect();
      return {
        after: (node.textContent ?? "").length - end,
        across: Math.abs(caret.left - letter.right),
        down: Math.abs(caret.top - letter.top),
      };
    });
    expect(gap.after).toBe(0);
    expect(gap.across).toBeLessThan(2);
    expect(gap.down).toBeLessThan(2);
  }
  // Or this has shown nothing: the lines above the words moved while they were composed.
  expect(moved).toBeGreaterThan(0);
  await method.commit("日本の古い水車小屋");
  await expect(heroHeading()).toHaveText(`${title}日本の古い水車小屋`);
});
