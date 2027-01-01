import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { askAiBridge as ask } from "./ai-bridge.js";
import { timeForRun } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { editor, sideTab } from "./editor.js";
import { hiddenWindows, watchHiddenWindows } from "./hidden-windows.js";
import { drawDraft, ownComponent, storedOwn } from "./own-components.js";
import { exportFromEditor, readSite, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// An AI makes a section of the site's own, and changes it (#2169), through the real check, compiler
// and hidden view: code with mistakes is told what they are, code that passes joins the site in one
// undo step, and nothing of it is drawn or exported until the person keeps it.

const PRICES = ownComponent("return <h2>{title}<RichText value={blurb} /></h2>;", "", "Prices");
const CHANGED = ownComponent("return <h3>New: {title}</h3>;", "", "Prices");

/** How long a draw may take: a hidden view starts for it, and a compiler may. */
const DRAWN = { timeout: timeForRun(30_000) };

/** The review of the AI's section called `name`. */
const reviewOf = (page: Page, name: string) =>
  page.getByRole("dialog", { name: `Keep the Code in “${name}”?` });

/** What the review shows of it. */
const previewOf = (review: Locator) =>
  review
    .getByRole("region", { name: "Preview", exact: true })
    .frameLocator('iframe[title="Desktop"]');

test("an AI's section is checked, placed, asked about and undone", async ({
  app,
  page,
  folder,
}) => {
  const run = (name: string, input: object) =>
    ask(app, { kind: "command", name, input, app: "Claude" });
  const guide = (await ask(app, { kind: "query", name: "componentGuide", input: {} })) as {
    data: string;
  };
  expect(guide.data).toContain("defineCustomComponent");
  expect(guide.data.trimEnd().endsWith("END OF THE GUIDE")).toBe(true);

  // Every line with the mistake (#3140), and nothing in the site for it.
  const wrong = `${PRICES}\nfetch("/a");\nfetch("/b");`;
  const lines = wrong.split("\n").flatMap((line, at) => (line.startsWith("fetch") ? [at + 1] : []));
  const refused = await run("createComponent", { source: wrong });
  expect(refused).toMatchObject({ status: "refused", problems: [{ lines }] });
  expect((await readSite(page))?.components).toEqual({});

  const made = (await run("createComponent", { source: PRICES, examples: ["title"] })) as {
    id: string;
  };
  expect(made).toMatchObject({ status: "done", label: "AI (Claude): Added “Prices”" });
  const pageId = (await readSite(page))?.homePageId;
  const placed = (await run("addNode", {
    location: { kind: "page", pageId },
    type: made.id,
    values: {},
    index: 0,
  })) as { id: string };
  expect(placed).toMatchObject({ status: "done", label: "AI (Claude): Added Prices" });

  // The check's own view went with it, and the canvas asks for the person's yes.
  const { canvas, right } = editor(page);
  const placeholder = canvas.getByText("You haven’t chosen to keep the code in “Prices”");
  const drawn = canvas.getByRole("heading", { name: "Our bread" });
  await expect(placeholder).toBeVisible();
  await expect(drawn).toHaveCount(0);
  expect(await hiddenWindows(app, "webforge-component:")).toEqual([]);

  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  const report = await exportFromEditor(page, undefined, "Leave it out");
  expect(report).toContain("“Prices” was left out: you haven’t chosen to keep its code.");
  expect(readFileSync(join(exported, "index.html"), "utf8")).not.toContain("Our bread");
  await page.keyboard.press("Escape");

  // Looked at, then kept, it's drawn on the page; its view went with its drawing (#2170).
  await clickOnCanvas(placeholder);
  await right.getByRole("button", { name: "Keep the Code…" }).click();
  const review = reviewOf(page, "Prices");
  await expect(review.getByText("Claude made this.")).toBeVisible();
  await expect(previewOf(review).getByText("Our bread")).toBeVisible(DRAWN);
  expect(await hiddenWindows(app, "webforge-component:")).toEqual([]);
  await expect(drawn).toHaveCount(0);
  await review.getByRole("button", { name: "Keep the Code" }).click();
  await expect(review).toHaveCount(0);
  await expect(drawn).toBeVisible();
  // And it's in the website, with nothing to ask.
  const kept = join(folder, "kept");
  await stubFileDialogs(app, kept);
  await exportFromEditor(page);
  expect(readFileSync(join(kept, "index.html"), "utf8")).toContain("Our bread");
  await page.keyboard.press("Escape");

  // Changed by the AI, its new code waits for a yes of its own.
  const code = await ask(app, { kind: "query", name: "componentCode", input: { type: made.id } });
  expect(code).toMatchObject({ status: "done", data: { source: PRICES } });
  const { codeVersion } = (code as { data: { codeVersion: string } }).data;
  expect(
    await run("changeComponent", { type: made.id, codeVersion, source: CHANGED }),
  ).toMatchObject({
    status: "done",
    label: "AI (Claude): Changed “Prices”",
  });
  await expect(placeholder).toBeVisible();
  await expect(drawn).toHaveCount(0);

  // Each its own step: Undo brings back the code that was kept, then takes the rest away.
  const undo = page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(drawn).toBeVisible();
  await undo.click();
  await expect(drawn).toHaveCount(0);
  await undo.click();
  await expect.poll(async () => (await readSite(page))?.components).toEqual({});
});

/** What an AI's code could try that its check can't read, as it asks for each by a name in two parts. */
const PRYING = ownComponent(
  `return <p>{[
    typeof own["fe" + "tch"], typeof own["req" + "uire"], typeof own["pro" + "cess"],
    typeof own["webfo" + "rge"], stored(),
  ].join()}</p>;`,
  `const own = globalThis as any;
const stored = () => {
  try { return typeof own["local" + "Storage"]; } catch (error) { return "threw"; }
};`,
  "Prying",
);

test("one on no page is discarded from the Add panel, and a changed one gets its kept code back", async ({
  app,
  page,
}) => {
  const run = (name: string, input: object) =>
    ask(app, { kind: "command", name, input, app: "Claude" });
  const own = async () => Object.values((await readSite(page))?.components ?? {});
  const panel = await sideTab(page, "Left", "Add");
  const openReview = async () => {
    await panel.getByRole("button", { name: "Actions for “Prices”" }).click();
    await page.getByRole("menuitem", { name: "Keep the Code…" }).click();
    const review = reviewOf(page, "Prices");
    await expect(review.getByRole("button", { name: "Keep the Code" })).toBeEnabled(DRAWN);
    return review;
  };

  expect(await run("createComponent", { source: PRICES })).toMatchObject({ status: "done" });
  await (await openReview()).getByRole("button", { name: "Discard" }).click();
  await expect(reviewOf(page, "Prices")).toHaveCount(0);
  await expect.poll(own).toEqual([]);

  const made = (await run("createComponent", { source: PRICES })) as {
    id: string;
    codeVersion: string;
  };
  await (await openReview()).getByRole("button", { name: "Keep the Code" }).click();
  await expect(panel.getByText("Code not kept yet")).toHaveCount(0);
  const { id: type, codeVersion } = made;
  const changed = await run("changeComponent", { type, codeVersion, source: CHANGED });
  expect(changed).toMatchObject({ status: "done" });
  const review = await openReview();
  await expect(
    review.getByText("Claude changed this. You'd kept the code it had before."),
  ).toBeVisible();
  await expect(previewOf(review).getByText("New: Our bread")).toBeVisible(DRAWN);
  await review.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText("“Prices” has its earlier code back.")).toBeVisible();
  // Once it's saved: the notice comes first.
  await expect.poll(own).toMatchObject([{ source: PRICES }]);
  // A change made from the code that was discarded isn't made (#3203).
  const { codeVersion: discarded } = changed as { codeVersion: string };
  expect(
    await run("changeComponent", { type, codeVersion: discarded, source: `${CHANGED}\n` }),
  ).toMatchObject({ status: "refused", message: expect.stringContaining("has changed since") });
  // It was kept, so there's nothing to ask about it.
  await expect(panel.getByText("Code not kept yet")).toHaveCount(0);
});

test("a draft is drawn in a sealed view of its own, never shown, which goes with its drawing", async ({
  app,
  page,
}) => {
  const made = await ask(app, {
    kind: "command",
    name: "createComponent",
    input: { source: PRYING },
    app: "Claude",
  });
  expect(made).toMatchObject({ status: "done" });
  const views = await watchHiddenWindows(app, "webforge-component:");
  const drawn = await drawDraft(page, PRYING);
  expect(drawn.drawing).toMatchObject({
    status: "drawn",
    html: "<p>undefined,undefined,undefined,undefined,threw</p>",
  });
  expect(await views()).toMatchObject([{ shown: false, focused: false }]);
  expect(await hiddenWindows(app, "webforge-component:")).toEqual([]);
});

/** Two that came with a site, each with what its file says of whether it was kept. */
const CAME_WITH = (["pricecard0000000", "openingtimes0000"] as const).map((id, at) => ({
  ...storedOwn(id, `Came with it ${at}`, "return <h2>{title}</h2>;"),
  kept: at === 0,
}));

test.describe("what a site's file says of its own sections", () => {
  test.use({
    siteFile: {
      name: "Rosa's Bakery",
      build: (site) => {
        for (const component of CAME_WITH) {
          site.components[component.id] = component;
          site.pages[site.homePageId]?.doc.content.unshift(
            testNode(component.type, `use-${component.id}`),
          );
        }
      },
    },
  });

  test("never makes one an AI's: it's asked about, and not drawn", async ({ app, page }) => {
    const views = await watchHiddenWindows(app, "webforge-component:");
    const panel = await sideTab(page, "Left", "Add");
    for (const { descriptor, source } of CAME_WITH) {
      await panel.getByRole("button", { name: `Actions for “${descriptor.label}”` }).click();
      await page.getByRole("menuitem", { name: "Keep the Code…" }).click();
      const question = page.getByRole("alertdialog", { name: new RegExp(descriptor.label) });
      await expect(question).toBeVisible();
      await expect(reviewOf(page, descriptor.label)).toHaveCount(0);
      await question.getByRole("button", { name: "Not Now" }).click();
      await expect(question).toHaveCount(0);
      // Nor when the window asks for it itself.
      expect((await drawDraft(page, source)).drawing).toEqual({ status: "untrusted" });
    }
    expect(await views()).toEqual([]);
  });
});
