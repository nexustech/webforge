import { readFileSync } from "node:fs";
import { join } from "node:path";
import { askAiBridge as ask } from "./ai-bridge.js";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { hiddenWindows } from "./hidden-windows.js";
import { ownComponent } from "./own-components.js";
import { answerQuestion } from "./questions.js";
import { exportFromEditor, readSite, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// An AI makes a section of the site's own, and changes it (#2169), through the real check, compiler
// and hidden view: code with mistakes is told what they are, code that passes joins the site in one
// undo step, and nothing of it is drawn or exported until the person keeps it.

const PRICES = ownComponent("return <h2>{title}<RichText value={blurb} /></h2>;", "", "Prices");
const CHANGED = ownComponent("return <h3>New: {title}</h3>;", "", "Prices");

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

  // Kept, it's drawn; changed by the AI, its new code waits for a yes of its own.
  await clickOnCanvas(placeholder);
  await right.getByRole("button", { name: "Keep the Code…" }).click();
  await answerQuestion(page.getByRole("alertdialog"), "Keep the Code", "The question to keep it");
  await expect(drawn).toBeVisible({ timeout: 20_000 });
  const code = await ask(app, { kind: "query", name: "componentCode", input: { type: made.id } });
  expect(code).toMatchObject({ status: "done", data: { source: PRICES } });
  expect(await run("changeComponent", { type: made.id, source: CHANGED })).toMatchObject({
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
