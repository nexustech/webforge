import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { COMPONENT, EXAMPLE_ATTRIBUTE } from "@webforge/engine/puck-dom";
import type { Oklch } from "@webforge/model";
import { listenOnUsablePort } from "@webforge/publish/ports";
import { type ModelServerOptions, startModelServer } from "@webforge/test-utils/model-server";
import { brandedTheme, brandFromImage, themePreset } from "@webforge/themes";
import { OPEN_WAIT } from "./budget.js";
import { clickOnCanvas, editOnCanvas } from "./canvas-click.js";
import { editor, sideTab } from "./editor.js";
import { APP_START_TIMEOUT_MS, waitForCanvas } from "./launch.js";
import { answerInMain } from "./main-answers.js";
import { chooseFromMenu } from "./menus.js";
import { draftedTexts, heldAnswer, turnOnAssistant } from "./model-server.js";
import { closeSite, type RendererWindow, readSite, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// The quick start (QS-1…QS-4, 3.11b): from the start screen's Start a site, through its four steps,
// into the editor on a site that is already the person's.

// Each test's app starts on the start screen, with no site open (test.ts).
test.use({ launch: { site: false } });

test("starts a site from the quick start's answers: the business, a look, pages, colours and details", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Rosa's Bakery.wforge"));

  // The welcome's card, its name the start of what it says (#1167: the actions show once).
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });

  // Your business.
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  // Empty, not filled in with a name to delete; an empty one makes "My site" (#1167), as its
  // hint says: no placeholder, which would read as a name typed in (#1453).
  const name = quickStart.getByRole("textbox", { name: "Business or site name" });
  await expect(name).toHaveValue("");
  await expect(name).not.toHaveAttribute("placeholder");
  await expect(name).toHaveAccessibleDescription(
    "Leave it empty to call it “My site”. You can rename it any time.",
  );
  await name.fill("Rosa's Bakery");
  await quickStart.getByRole("textbox", { name: "What you do" }).fill("Bread and cakes");
  await quickStart.getByRole("button", { name: "Next" }).click();

  // A look: the type's template, in its theme.
  await expect(quickStart.getByRole("radio", { name: /^Café/ })).toBeChecked();
  await expect(quickStart.getByRole("radio", { name: "Bistro", exact: true })).toBeChecked();
  await quickStart.getByRole("button", { name: "Next" }).click();

  // Pages: one of the template's left out, one suggested page added.
  await quickStart.getByRole("checkbox", { name: "About us" }).uncheck();
  await quickStart.getByRole("checkbox", { name: "Private hire" }).check();
  await quickStart.getByRole("button", { name: "Next" }).click();

  // Colours and details.
  // Another curated theme's brand colours, fitted to Bistro's surfaces.
  // Its label: the radio itself is visually hidden.
  await quickStart.getByText("Workshop", { exact: true }).click();
  await expect(quickStart.getByRole("radio", { name: "Workshop" })).toBeChecked();
  await quickStart.getByRole("textbox", { name: "Phone" }).fill("+44 113 496 0000");
  await quickStart.getByRole("textbox", { name: "Web address" }).fill("https://rosas.example");
  await quickStart.getByRole("button", { name: "Create site" }).click();

  // The editor, on the café's home page, as the person's own.
  await expect(
    editor(page).canvas.locator("h1", {
      hasText: "Good coffee and proper breakfasts",
    }),
  ).toBeVisible({ timeout: OPEN_WAIT });
  // What they do, in the Hero, not the sample café's line (#1167).
  const hero = editor(page).canvas;
  await expect(hero.getByText("Bread and cakes", { exact: true })).toBeVisible();
  await expect(hero.getByText(/in a small and friendly café/)).toHaveCount(0);
  const { site } = (await page.evaluate(() =>
    (window as unknown as RendererWindow).webforge.project.readSite(),
  )) as {
    site: {
      settings: {
        general: { name: string; description?: string; businessType?: string };
        address: { url?: string };
        contact: { phone?: string };
      };
      theme: { preset: string; colors: Record<string, Oklch> };
      pages: Record<string, { title: string }>;
    };
  };
  expect(site.settings.general).toMatchObject({
    name: "Rosa's Bakery",
    description: "Bread and cakes",
  });
  expect(site.settings.contact.phone).toBe("+44 113 496 0000");
  expect(site.settings.address.url).toBe("https://rosas.example");
  // The business type, for search engines (SEO-9).
  expect(site.settings.general.businessType).toBe("food");
  expect(site.theme.preset).toBe("bistro");
  // Workshop's brand colours fitted to Bistro's surfaces, as the palette's swatches showed them:
  // its Brand, Accent and Second accent, as an image of those three would give them.
  const bistro = themePreset("bistro");
  const workshop = themePreset("workshop");
  if (bistro === undefined || workshop === undefined) throw new Error("no preset");
  const roles = ["primary", "secondary", "accent"] as const;
  // Shares 3, 2, 1: the quick start weights a palette's Brand, Accent and Second accent that way
  // (`brandFor` in quick-start.ts), so a change there shows here as a weighting, not a theme bug.
  const proposal = brandFromImage(
    roles.map((role, index) => ({ color: workshop.colors[role], share: 3 - index })),
    bistro,
  );
  if (proposal === undefined) throw new Error("no palette");
  const expected = brandedTheme(bistro, proposal);
  for (const role of [...roles, "primary-content"] as const) {
    expect(site.theme.colors[role], role).toEqual(expected.colors[role]);
  }
  expect(site.theme.colors.primary).not.toEqual(bistro.colors.primary);
  // The name on the canvas, and the phone where the café writes it out: Visit us's contact
  // details. The café's own, not its sample business's.
  const canvas = editor(page).canvas;
  // The first shown: the phone menu keeps a copy of the name, hidden on a wide screen.
  const shown = async (text: string) => {
    const first = canvas.getByText(text).filter({ visible: true }).first();
    await first.scrollIntoViewIfNeeded();
    await expect(first, text).toBeVisible();
  };
  await shown("Rosa's Bakery");
  await editor(page).right.getByRole("tab", { name: "Site", exact: true }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: /^Visit us/ })
    .click();
  await shown("+44 113 496 0000");
  await expect(canvas.getByText("The Copper Kettle")).toHaveCount(0);
  const titles = Object.values(site.pages).map((each) => each.title);
  expect(titles).toContain("Private hire");
  expect(titles).not.toContain("About us");
  expect(titles).toContain("Visit us");
});

test("starts a one-page site: every page a section of the home page, the menu scrolling to each (GA10, 5.9)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Brightside.wforge"));

  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Trades" }).click();
  await quickStart.getByRole("textbox", { name: "Business or site name" }).fill("Brightside");
  await quickStart.getByRole("button", { name: "Next" }).click();
  await quickStart.getByRole("button", { name: "Next" }).click();

  // Pages: one page, of every page the template has.
  await expect(quickStart.getByRole("radio", { name: /^Separate pages/ })).toBeChecked();
  await quickStart.getByText("One page", { exact: true }).click();
  await expect(quickStart.getByRole("radio", { name: /^One page/ })).toBeChecked();
  await quickStart.getByRole("button", { name: "Create site" }).click();

  const canvas = editor(page).canvas;
  await expect(canvas.locator("h1").first()).toBeVisible({ timeout: OPEN_WAIT });
  const { site } = (await page.evaluate(() =>
    (window as unknown as RendererWindow).webforge.project.readSite(),
  )) as {
    site: {
      homePageId: string;
      pageOrder: string[];
      menu: {
        follows: string;
        items: { kind: string; label?: string; link?: { pageId: string; anchor?: string } }[];
      };
      layout: { header: { type: string; props: { sticky?: boolean } }[] };
    };
  };
  // The home page and "Page not found"; a section link for each of the template's other pages.
  expect(site.pageOrder).toHaveLength(2);
  expect(site.menu.follows).toBe("custom");
  const sections = site.menu.items.filter((item) => item.kind === "section");
  expect(sections.map((item) => item.label)).toEqual([
    "Services",
    "Our work",
    "About us",
    "Contact",
  ]);
  for (const item of sections) expect(item.link?.pageId).toBe(site.homePageId);
  expect(site.layout.header[0]?.props.sticky).toBe(true);
  // The Contact page's section, now on the home page, where the menu's link goes.
  const contact = canvas.locator(`#${sections.at(-1)?.link?.anchor}`);
  await contact.scrollIntoViewIfNeeded();
  await expect(contact).toBeVisible();
  await expect(contact.getByRole("heading", { name: "Get a quote" })).toBeVisible();
});

test("lets go of a template's made-up details one at a time, and keeps what's left (#3062, #3068)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Sam's Sparks.wforge"));
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Trades" }).click();
  await quickStart.getByRole("textbox", { name: "Business or site name" }).fill("Sam's Sparks");
  const create = quickStart.getByRole("button", { name: "Create site" });
  while (!(await create.isVisible())) {
    await quickStart.getByRole("button", { name: "Next" }).click();
  }
  await create.click();
  await waitForCanvas(page);
  await page.getByRole("button", { name: "Not Now" }).click();

  const { canvas, drawer } = editor(page);
  const examples = drawer.locator('[data-rule="sampleDetails"]');
  const row = (name: RegExp) => examples.getByRole("button", { name });
  await editor(page).togglePanels("Bottom");
  await expect(examples).toBeVisible();
  const confirm = row(/^This is correct: /);
  const before = await confirm.count();

  // One figure edited on the canvas: its mark goes with its text, and typing goes on after it.
  await editOnCanvas(canvas.getByText("1,200+", { exact: true }));
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("9");
  await expect(confirm).toHaveCount(before - 1);
  await page.keyboard.type("0");
  await expect(canvas.getByText("90", { exact: true })).toBeVisible();
  // Another said to be right.
  await row(/^This is correct: Stat.*“15”/).click();
  await expect(confirm).toHaveCount(before - 2);

  // A made-up name changed with Find and Replace, wherever it is.
  await page.keyboard.press("ControlOrMeta+F");
  await drawer.getByRole("searchbox", { name: "Find" }).fill("Priya");
  await drawer.getByRole("textbox", { name: "Replace with" }).fill("Jo");
  await drawer.getByRole("button", { name: "Replace All" }).click();
  await expect(drawer.getByRole("status")).toHaveText("Nothing found.");

  // One of three prices edited: the section's row names the other two.
  const pages = (await sideTab(page, "Right", "Site")).getByRole("list", { name: "Pages" });
  await pages.getByRole("button", { name: /^Services/ }).click();
  await editOnCanvas(canvas.getByText("£160", { exact: true }));
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("£140");

  // Saved, closed and opened again, what was dealt with stays so, and the rest is still listed.
  await closeSite(app, page);
  await page
    .getByRole("listitem")
    .filter({ hasText: "Sam's Sparks" })
    .getByRole("button")
    .first()
    .click();
  await waitForCanvas(page);
  await drawer.getByRole("tab", { name: "Site Check", exact: true }).click();
  await expect(examples.getByText("£550 and £850 look like examples")).toBeVisible();
  await expect(confirm).toHaveCount(before - 2);
  await expect(examples.getByText("“Dan”")).toBeVisible();
  for (const gone of ["“90”", "“15”", "“1,200+”", "“Priya”", "“Jo”", "£140", "£160"]) {
    await expect(examples.getByText(gone)).toHaveCount(0);
  }
});

test("marks a template's sample reviews as examples: outlined, opened from their chip, and confirmed (#1228)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Rosa's Cafe.wforge"));
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  await quickStart.getByRole("textbox", { name: "Business or site name" }).fill("Rosa's Cafe");
  const create = quickStart.getByRole("button", { name: "Create site" });
  // Through the steps as they come, nothing else given.
  while (!(await create.isVisible())) {
    await quickStart.getByRole("button", { name: "Next" }).click();
  }
  await create.click();
  await waitForCanvas(page);

  // The café's sample reviews, outlined on the canvas as examples.
  const canvas = editor(page).canvas;
  // A Testimonial is drawn by a view of its own: Puck's wrapper is outlined, by its hidden marker.
  const review = canvas.locator(`${COMPONENT}:has(> [${EXAMPLE_ATTRIBUTE}])`).first();
  await expect(review).toBeAttached({ timeout: OPEN_WAIT });
  // The notice that says it worked waits while the tour is offered (#1740).
  const ready = page.getByText("Your site is ready");
  await expect(ready).toHaveCount(0);
  // The tour a new site offers, declined: its card sits over the canvas.
  await page.getByRole("button", { name: "Not Now" }).click();
  // Then it says where the site is saved, and what to do next.
  await expect(ready).toBeVisible();
  await expect(
    page.getByText(
      /^Saved as “Rosa's Cafe\.wforge” in .+\. When it's ready to go online, choose Publish\.$/,
    ),
  ).toBeVisible();
  await review.scrollIntoViewIfNeeded();
  await clickOnCanvas(review);
  // Its bar's Example chip opens the text for editing.
  await canvas.getByRole("button", { name: "Example", exact: true }).click();
  // Its first text, focused for typing: plain text is editable as `plaintext-only`.
  const typing = canvas.locator("[contenteditable]:focus");
  await expect(typing).toHaveCount(1);
  await expect(typing).not.toHaveAttribute("contenteditable", "false");
  await page.keyboard.press("Escape");

  // Site Check lists each review once, and This Is Correct takes one off the list.
  await editor(page).togglePanels("Bottom");
  const examples = editor(page).drawer.locator('[data-rule="sampleDetails"]');
  const confirm = examples.getByRole("button", { name: /^This is correct: / });
  await expect(confirm.first()).toBeVisible();
  const before = await confirm.count();
  await confirm.first().click();
  await expect(confirm).toHaveCount(before - 1);
});

test("makes the site in the language chosen: the assistant is asked for French words, and Site Settings says French (#3150)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Boulangerie Rosa.wforge"));
  const server = await startModelServer({ listen: listenOnUsablePort });
  try {
    await turnOnAssistant(page, server);

    await page.getByRole("button", { name: /^Start a Site…/ }).click();
    const quickStart = page.getByRole("dialog", { name: "Start a site" });
    await quickStart.getByRole("radio", { name: "Food and drink" }).click();
    await quickStart
      .getByRole("textbox", { name: "Tell us about your business" })
      .fill("Une boulangerie familiale à Lyon.");
    // What New Site would give this computer in the UK, until the person chooses.
    const language = quickStart.getByRole("combobox", { name: "Site language" });
    await expect(language).toHaveValue("en-GB");
    await language.selectOption({ label: "French" });
    await expect(language).toHaveAccessibleDescription(/words in this language/);
    await quickStart.getByRole("button", { name: "Create site" }).click();

    // The draft, asked for in French: at once, as a model on this computer needs no question.
    const draft = page.getByRole("dialog", { name: "Words for Your Pages" });
    await expect(draft).toBeVisible({ timeout: OPEN_WAIT });
    await expect.poll(() => JSON.stringify(server.requests.at(0)?.body)).toContain("tagged fr");
    // The stand-in's reply is no draft: the template's words stay, and the language with them.
    await draft.getByRole("button", { name: "Keep the Template's Words" }).click();
    await expect(draft).toHaveCount(0);

    await chooseFromMenu(app, page, "Site", "Site Settings…");
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect(settings.getByRole("combobox", { name: "Language", exact: true })).toHaveValue(
      "fr",
    );
  } finally {
    await server.close();
  }
});

/** The words the stand-in gives text `nth` of `part`, found in the saved site by {@link WRITTEN}. */
const wordsOf = (part: number, nth: number) => `Part ${part}, text ${nth}.`;
const WRITTEN = /Part \d+, text \d+\./g;

/** A one-page café made from _Start a Site_ with its business described: its words' dialog. */
async function wordsForOnePage(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  await quickStart
    .getByRole("textbox", { name: "Tell us about your business" })
    .fill("A family bakery in Leeds.");
  await quickStart.getByRole("button", { name: "Next" }).click();
  await quickStart.getByRole("button", { name: "Next" }).click();
  await quickStart.getByText("One page", { exact: true }).click();
  await quickStart.getByRole("button", { name: "Create site" }).click();

  return page.getByRole("dialog", { name: "Words for Your Pages" });
}

for (const { ends, failing, step } of [
  { ends: "all of them", failing: undefined, step: "Wrote the home and About pages' words" },
  {
    ends: "those before a last part that fails",
    failing: 4,
    step: "Wrote some of the home and About pages' words",
  },
]) {
  test(`writes a one-page site's words in parts, and uses ${ends}, as one step (#3155)`, async ({
    app,
    page,
    folder,
  }) => {
    await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
      timeout: APP_START_TIMEOUT_MS,
    });
    await stubFileDialogs(app, join(folder, "Rosa's.wforge"));
    // How many texts each part was asked for, in turn.
    const asked: number[] = [];
    // The café's words on one page take four parts.
    const answers: ModelServerOptions["answers"] = [1, 2, 3, 4].map((part) => (body: unknown) => {
      const answer = draftedTexts(body, (nth) => wordsOf(part, nth));
      asked.push(answer.text?.match(WRITTEN)?.length ?? 0);
      return part === failing ? { text: "not a list" } : answer;
    });
    const server = await startModelServer({ listen: listenOnUsablePort, answers });
    try {
      await turnOnAssistant(page, server);
      const draft = await wordsForOnePage(page);
      const use = draft.getByRole("button", { name: "Use These" });
      await expect(use).toBeVisible({ timeout: OPEN_WAIT });
      expect(asked).toHaveLength(4);
      const left = draft.getByRole("region", { name: "Still the template's words" });
      await expect(left).toHaveCount(failing === undefined ? 0 : 1);
      const written = asked.flatMap((count, at) =>
        at + 1 === failing
          ? []
          : Array.from({ length: count }, (_, nth) => wordsOf(at + 1, nth + 1)),
      );
      if (failing !== undefined)
        await expect(left.getByRole("listitem")).toHaveCount(asked[3] ?? 0);

      // The last part was told of every text before it, and the first of none.
      const messages = server.requests.map(({ body }) => JSON.stringify(body));
      expect(messages[0]).not.toContain("alreadyWritten");
      expect(messages[3]?.match(WRITTEN)).toEqual(
        written.filter((words) => !words.startsWith("Part 4")),
      );

      await use.click();
      await expect(draft).toHaveCount(0);
      await expect
        .poll(async () =>
          JSON.stringify(await readSite(page))
            .match(WRITTEN)
            ?.toSorted(),
        )
        .toEqual(written.toSorted());
      await sideTab(page, "Left", "Undo History");
      // The newest first, over the page as it opened.
      await expect(editor(page).undoSteps).toHaveCount(2);
      await expect(editor(page).undoSteps.first()).toContainText(step);
    } finally {
      await server.close();
    }
  });
}

type Box = { x: number; y: number; width: number; height: number };

/** Where `button` is drawn. */
async function boxOf(button: Locator): Promise<Box> {
  const box = await button.boundingBox();
  if (box === null) throw new Error("The button isn't drawn");
  return box;
}

/** The names of `dialog`'s buttons that are now where another was, at `was`. */
async function buttonsAt(dialog: Locator, was: Box): Promise<string[]> {
  const names: string[] = [];
  for (const button of await dialog.getByRole("button").all()) {
    const box = await button.boundingBox();
    if (box === null) continue;
    const apart =
      box.x >= was.x + was.width ||
      was.x >= box.x + box.width ||
      box.y >= was.y + was.height ||
      was.y >= box.y + box.height;
    if (!apart) names.push(await button.innerText());
  }
  return names;
}

test("keeps the words written on a double-click of Stop Writing, whatever comes next (#3155)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Rosa's.wforge"));
  const drafts = (body: unknown) => draftedTexts(body, (nth) => `Words ${nth}, for a bakery.`);
  const stopped = heldAnswer({ text: "not a list" });
  const failure = heldAnswer({ text: "not a list" });
  const server = await startModelServer({
    listen: listenOnUsablePort,
    answers: [drafts, stopped.answer, failure.answer, drafts, drafts, drafts],
  });
  try {
    await turnOnAssistant(page, server);
    const draft = await wordsForOnePage(page);
    const stop = draft.getByRole("button", { name: "Stop Writing" });
    const rest = draft.getByRole("button", { name: "Write the Rest" });
    const writing = async (requests: number) => {
      await expect(draft.getByText(/^Writing part 2 of 4/)).toBeVisible({ timeout: OPEN_WAIT });
      await expect.poll(() => server.requests.length).toBe(requests);
      return boxOf(stop);
    };
    const whileWriting = await writing(2);
    await stop.dblclick();
    await expect(draft.getByText("You stopped the writing.")).toBeVisible();
    await expect(draft.getByRole("status")).toBeFocused();
    expect(await draft.getByRole("textbox").count()).toBeGreaterThan(0);
    expect(await buttonsAt(draft, whileWriting)).toEqual([]);

    await rest.click();
    const beforeFailure = await writing(3);
    failure.letGo();
    await expect(draft.getByRole("alert")).toBeVisible();
    expect(await buttonsAt(draft, beforeFailure)).toEqual([]);

    await rest.click();
    await expect(draft.getByRole("button", { name: "Try Again" })).toBeVisible();
    expect(await buttonsAt(draft, beforeFailure)).toEqual([]);
  } finally {
    stopped.letGo();
    failure.letGo();
    await server.close();
  }
});

test("stays open on a second click of Use on This Site and Try Again, and still as an example is corrected (#3155)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Rosa's.wforge"));
  // One example: a price nobody gave, in the first text of the first part. The café's testimonials
  // are left empty, as whatever is written in one is an example (#1533), and stays one.
  const wordsAs = (role: string) =>
    role.includes("Testimonial ·") ? "" : "Fresh bread, every day.";
  const words = (body: unknown) => draftedTexts(body, (_, role) => wordsAs(role));
  const priced = (body: unknown) =>
    draftedTexts(body, (nth, role) => (nth === 1 ? "Loaves from £3.50" : wordsAs(role)));
  const first = heldAnswer({ text: "not a list" });
  const again = heldAnswer({ text: "not a list" });
  const server = await startModelServer({
    listen: listenOnUsablePort,
    answers: [first.answer, priced, words, words, words, again.answer],
  });
  try {
    // A server's sites are each asked about first, but main has no question for one on this
    // computer: it says this site hasn't been asked, until the question shows.
    await turnOnAssistant(page, server, "server");
    const mainAnswersAgain = await answerInMain(app, "assistant:site-consent", {
      answer: { asked: false, allowed: false },
    });
    const draft = await wordsForOnePage(page);
    const firstPart = draft.getByText(/part 1 of 4/);

    // The answer is kept before the dialog changes: the second click comes once it has.
    const allow = draft.getByRole("button", { name: "Use on This Site" });
    await expect(allow).toBeVisible({ timeout: OPEN_WAIT });
    await mainAnswersAgain();
    const allowed = await boxOf(allow);
    await allow.click();
    await expect(firstPart).toBeVisible();
    await expect.poll(() => server.requests.length).toBe(1);
    expect(await buttonsAt(draft, allowed)).toEqual([]);
    await page.mouse.click(allowed.x + allowed.width / 2, allowed.y + allowed.height / 2);
    await expect(firstPart).toBeVisible();

    first.letGo();
    const tryAgain = draft.getByRole("button", { name: "Try Again" });
    await tryAgain.click();
    const boxes = draft.getByRole("textbox");
    await expect(draft.getByRole("button", { name: "Use These" })).toBeVisible();
    await expect(tryAgain).toBeVisible();

    // The last example corrected: its badge and the note go, and nothing below them moves.
    const note = draft.getByText(/^1 text holds an example/);
    await expect(note).toBeVisible();
    await boxes.first().focus();
    const before = [await boxOf(boxes.first()), await boxOf(boxes.nth(1))];
    await boxes.first().press("End");
    await boxes.first().press("0");
    await expect(note).toBeHidden();
    expect([await boxOf(boxes.first()), await boxOf(boxes.nth(1))]).toEqual(before);

    const asked = await boxOf(tryAgain);
    await tryAgain.dblclick();
    await expect.poll(() => server.requests.length).toBe(6);
    await expect(firstPart).toBeVisible();
    expect(await buttonsAt(draft, asked)).toEqual([]);
  } finally {
    first.letGo();
    again.letGo();
    await server.close();
  }
});
