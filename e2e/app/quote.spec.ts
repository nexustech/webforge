import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import { blogSite } from "./blog-site.js";
import { clickOnCanvas, editOnCanvas, editRichText } from "./canvas-click.js";
import { placeCaret, selectText } from "./caret.js";
import { editor } from "./editor.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// A Quote on the page (#1533): its words and who said them are typed there, each its own step, and
// exported as a quotation. And a post imported with one (#3143): it stays one as its text is edited.

test("adds a Quote, typed on the page, an undo step each, and exports it as one (#1533)", async ({
  app,
  page,
  folder,
}) => {
  const { canvas, left, undoSteps, addFromPanel, selectSection } = editor(page);
  await addFromPanel("Elements", "Quote");
  const quote = canvas.locator(".site-quote");
  const words = quote.locator(`blockquote ${RICH_TEXT}`);
  await expect(quote.locator("blockquote")).toHaveText("Add your quote here.");

  await editRichText(words);
  await selectText(words);
  await page.keyboard.type("Best bread in town.");
  await expect(words).toHaveText("Best bread in town.");
  await editOnCanvas(quote.locator("figcaption").getByText("Add their name"));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Sam");
  await selectSection();
  await left.getByRole("tab", { name: "Undo History" }).click();
  await expect(undoSteps.nth(0)).toHaveText("Edited Quote who said it");
  await expect(undoSteps.nth(1)).toHaveText("Edited Quote text");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(quote.locator("figcaption")).toContainText("Add their name");
  await expect(quote.locator("blockquote")).toHaveText("Best bread in town.");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(quote.locator("blockquote")).toHaveText("Add your quote here.");
  await page.keyboard.press("ControlOrMeta+y");
  await page.keyboard.press("ControlOrMeta+y");
  await expect(quote.locator("figcaption")).toContainText("Sam");

  const exported = join(folder, "site");
  await stubFileDialogs(app, exported);
  await exportFromEditor(page);
  const html = readFileSync(join(exported, "index.html"), "utf8").replace(/>\s+/g, ">");
  expect(html).toMatch(
    /<blockquote[^>]*><div class="contents"><p>Best bread in town\.<\/p>\s*<\/div>\s*<\/blockquote>/,
  );
  // Nothing for where it's from, which was left empty.
  expect(html).toMatch(/<figcaption[^>]*><span[^>]*>Sam<\/span>\s*<\/figcaption>/);
});

test.describe("a post with a quotation", () => {
  test.use({ siteFile: { name: "Rosa's Bakery", build: blogSite } });

  test("keeps it as it's imported, edited and exported (#3143)", async ({ app, page, folder }) => {
    const post = join(folder, "visit.md");
    writeFileSync(post, "# A visit\n\nSam came by.\n\n> Best bread in town\n\nCome too.\n");
    await stubFileDialogs(app, post);
    const { canvas, right } = editor(page);
    await right.getByRole("tab", { name: "Site" }).click();
    await right.getByRole("button", { name: "Actions for “Blog”" }).click();
    await page.getByRole("menuitem", { name: "Import Posts…" }).click();

    const text = canvas.locator(RICH_TEXT).filter({ hasText: "Sam came by." });
    const quotation = text.locator("blockquote");
    await clickOnCanvas(canvas.getByText("Best bread in town"));
    await expect(quotation).toHaveText("Best bread in town");
    await expect(quotation).toHaveCSS("border-left-width", "4px");
    await expect(text).toBeFocused();
    await placeCaret(quotation, "end");
    await page.keyboard.type(", she said");
    await expect(quotation).toHaveText("Best bread in town, she said");
    // Another paragraph of it, which Backspace at its start makes ordinary text.
    await page.keyboard.press("Enter");
    await page.keyboard.type("Not her words");
    await expect(quotation.locator("p")).toHaveText([
      "Best bread in town, she said",
      "Not her words",
    ]);
    await placeCaret(quotation.locator("p").last(), "start");
    await page.keyboard.press("Backspace");
    await expect(quotation).toHaveText("Best bread in town, she said");
    await expect(text.getByText("Not her words")).toBeVisible();

    const exported = join(folder, "site");
    await stubFileDialogs(app, exported);
    await exportFromEditor(page);
    const html = readFileSync(join(exported, "blog/a-visit.html"), "utf8");
    expect(html.replace(/>\s+/g, ">")).toMatch(
      /<blockquote><p>Best bread in town, she said<\/p>\s*<\/blockquote>/,
    );
  });
});
