import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { listenOnUsablePort } from "@webforge/publish/ports";
import { type ModelServerOptions, startModelServer } from "@webforge/test-utils/model-server";
import { OPEN_WAIT } from "./budget.js";
import { overlapping } from "./canvas-click.js";
import { boxOf } from "./drag.js";
import { editor, sideTab } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { APP_START_TIMEOUT_MS, MOTION_TAG, type WebforgeApp, waitForCanvas } from "./launch.js";
import { assistantStatus, draftedTexts, turnOnAssistant } from "./model-server.js";
import { answerUnsaved } from "./save-status.js";
import { closeSite, closeWindow, readSite, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";
import { wordsForOnePage } from "./words-dialog.js";

// The assistant's settings, opened over Words for Your Pages by a message that sends the person
// there (#3181): the business's description is given once, so the draft has to be there after.

test.use({ launch: { site: false } });

/** What a month's limit is until the person changes it (`MONTHLY_LIMIT_DEFAULT_USD`). */
const LIMIT_USD = 5;

const WORDS = /Words \d+, for a bakery\./g;
const drafts = (body: unknown) => draftedTexts(body, (nth) => `Words ${nth}, for a bakery.`);

/** The draft of a new one-page café's words, from a model that gives `answers` in turn. */
async function draftFrom(
  { app, page, folder }: { app: WebforgeApp; page: Page; folder: string },
  answers: NonNullable<ModelServerOptions["answers"]>,
) {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(folder, "Rosa's.wforge"));
  const server = await startModelServer({ listen: listenOnUsablePort, answers });
  await turnOnAssistant(page, server);
  const draft = await wordsForOnePage(page);
  return {
    server,
    draft,
    open: draft.getByRole("button", { name: "Assistant Settings…" }),
    settings: page.getByRole("dialog", { name: "Assistant", exact: true }),
  };
}

/**
 * How long each press of a double-click, and the gap between the two, lasts: a person's ordinary
 * double-click. The gap is what's tested, not a wait for the app: the second press has to come once
 * the settings have gone (about 150 ms) and within the 500 ms that make it a double-click.
 */
const PRESS_MS = 200;

const closeButton = (settings: Locator) =>
  settings.locator("[data-way-out]").filter({ hasText: "Close" });

/** Sets the month's limit to $10 in the assistant's settings, and closes them. */
async function raiseLimit(settings: Locator): Promise<void> {
  await settings.getByRole("spinbutton").fill("10");
  await settings.getByRole("button", { name: "Set Limit" }).click();
  await expect(settings.getByText(/\$10/)).toBeVisible();
  await closeButton(settings).click();
  await expect(settings).toHaveCount(0);
}

test("raises the limit met part-way, and has only the rest written, as one step", async ({
  app,
  page,
  folder,
}) => {
  const { server, draft, open, settings } = await draftFrom({ app, page, folder }, [
    // The first part takes the whole month's limit.
    (body) => ({ ...drafts(body), costUsd: LIMIT_USD }),
    drafts,
    drafts,
    drafts,
  ]);
  try {
    await expect(draft.getByRole("alert")).toContainText("This month's limit is reached", {
      timeout: OPEN_WAIT,
    });
    const boxes = draft.getByRole("textbox");
    const written = await boxes.count();
    const texts = await draft.getByRole("listitem").count();
    await boxes.first().fill("Rise and shine");

    await open.click();
    // Once they've loaded: in the first few milliseconds, faster than a person, Esc is still the draft's.
    await expect(settings.getByRole("button", { name: "Turn Off" })).toBeVisible();
    // Esc closes the settings alone, and the focus goes back to what opened them.
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await expect(open).toBeFocused();
    await open.click();
    await raiseLimit(settings);

    await expect(open).toBeFocused();
    await expect(draft.getByRole("alert")).toContainText("The assistant's settings have changed.");
    await expect(boxes.first()).toHaveValue("Rise and shine");
    await expect(boxes).toHaveCount(written);
    await expect(draft.getByRole("listitem")).toHaveCount(texts);
    expect(server.requests).toHaveLength(1);

    await draft.getByRole("button", { name: "Write the Rest" }).click();
    await expect(draft.getByRole("button", { name: "Try Again" })).toBeVisible();
    // The three parts left, each told of the changed words.
    expect(server.requests).toHaveLength(4);
    expect(JSON.stringify(server.requests[1]?.body)).toContain("Rise and shine");
    await draft.getByRole("button", { name: "Use These" }).click();
    await expect.poll(async () => JSON.stringify(await readSite(page))).toContain("Rise and shine");
    expect(JSON.stringify(await readSite(page)).match(WORDS)?.length).toBe(texts - 1);
    await sideTab(page, "Left", "Undo History");
    await expect(editor(page).undoSteps).toHaveCount(2);
  } finally {
    await server.close();
  }
});

test("opens the settings on a double-click with nothing in them changed, then writes from the same description", async ({
  app,
  page,
  folder,
}) => {
  const { server, draft, open, settings } = await draftFrom({ app, page, folder }, [
    // One that can't be used, and takes the whole month's limit.
    { text: "not a list", costUsd: LIMIT_USD },
    drafts,
    { refused: 401 },
  ]);
  try {
    const status = () => assistantStatus(page);
    /** Double-clicks the button at each end, at both sizes: the settings stay open, unchanged. */
    const doubleClicks = async (says: string) => {
      const unchanged = await status();
      for (const size of [
        { width: 960, height: 600 },
        { width: 1366, height: 768 },
      ]) {
        await sizeWindow(app, page, size);
        const { width = 0, height = 0 } = (await open.boundingBox()) ?? {};
        for (const x of [4, width - 4]) {
          await open.dblclick({ position: { x, y: height / 2 } });
          await expect(settings.getByRole("button", { name: "Turn Off" })).toBeVisible();
          await expect(page.getByRole("dialog")).toHaveCount(1);
          expect(await status(), `${says}, ${size.width} px wide, at ${x}`).toEqual(unchanged);
          await page.keyboard.press("Escape");
          await expect(settings).toHaveCount(0);
        }
      }
    };

    await expect(draft.getByRole("alert")).toBeVisible({ timeout: OPEN_WAIT });
    await draft.getByRole("button", { name: "Try Again" }).click();
    await expect(draft.getByRole("alert")).toContainText("This month's limit is reached");
    // Refused before the model was asked.
    expect(server.requests).toHaveLength(1);
    expect(await status()).toMatchObject({ enabled: true });
    await doubleClicks("nothing written");

    await open.click();
    await raiseLimit(settings);
    await draft.getByRole("button", { name: "Try Again" }).click();
    // Its first part is written from the same description, and its second refused.
    await expect(draft.getByRole("alert")).toContainText("didn't accept your key");
    expect(server.requests[1]?.body).toEqual(server.requests[0]?.body);
    await doubleClicks("part-way");
  } finally {
    await server.close();
  }
});

for (const { motion, tag } of [
  { motion: "reduced motion", tag: [] },
  // The settings take a moment to go, as people see them.
  { motion: "motion", tag: [MOTION_TAG] },
]) {
  test(`keeps the words when the settings' Close is double-clicked, with ${motion}`, {
    tag,
  }, async ({ app, page, folder }) => {
    test.fixme(
      process.platform === "win32" && motion === "reduced motion",
      "#3226: the page loaded again as its size was read, once on Windows",
    );
    const { server, draft, open, settings } = await draftFrom({ app, page, folder }, [
      (body) => ({ ...drafts(body), costUsd: LIMIT_USD }),
    ]);
    try {
      await sizeWindow(app, page, { width: 960, height: 600 });
      await expect(draft.getByRole("alert")).toContainText("This month's limit is reached", {
        timeout: OPEN_WAIT,
      });
      const first = draft.getByRole("textbox").first();
      await first.fill("Rise and shine");
      const keep = await boxOf(
        draft.getByRole("button", { name: "Keep the Template's Words" }),
        "Keep the Template's Words",
      );

      await open.click();
      await closeButton(settings).scrollIntoViewIfNeeded();
      const close = await boxOf(closeButton(settings), "Close");
      // Where the two overlap, so the second click lands on the draft's button.
      expect(overlapping(close, keep)).toBe(true);
      const middle = (from: "x" | "y", size: "width" | "height") =>
        (Math.max(close[from], keep[from]) +
          Math.min(close[from] + close[size], keep[from] + keep[size])) /
        2;
      await page.mouse.click(middle("x", "width"), middle("y", "height"), {
        clickCount: 2,
        delay: PRESS_MS,
      });

      await expect(settings).toHaveCount(0);
      await expect(first).toHaveValue("Rise and shine");
    } finally {
      await server.close();
    }
  });
}

test("leaves nothing over the start screen, and no draft, when the site closes under the settings", async ({
  app,
  page,
  folder,
  relaunch,
}) => {
  const { server, draft, open, settings } = await draftFrom({ app, page, folder }, [
    drafts,
    { refused: 401 },
  ]);
  try {
    await expect(draft.getByRole("alert")).toBeVisible({ timeout: OPEN_WAIT });
    await draft.getByRole("textbox").first().fill("Rise and shine");
    await open.click();
    await expect(settings).toBeVisible();

    if (process.platform === "darwin") {
      // Only the system's menu bar can be reached over a dialog.
      const { asked } = await answerUnsaved(app, "Close Without Saving");
      await closeSite(app, page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await asked()).toEqual([]);
      await page.getByRole("listitem").getByRole("button").first().click();
      await waitForCanvas(page);
      await expect(draft).toHaveCount(0);
      return;
    }
    // The site itself is saved, so nothing is asked, as with the draft alone: a box left unanswered
    // here would keep the app open.
    await closeWindow(app);
    const again = await relaunch({ site: false });
    await expect(again.page.getByRole("heading", { name: "Get started" })).toBeVisible({
      timeout: APP_START_TIMEOUT_MS,
    });
    await expect(again.page.getByRole("dialog")).toHaveCount(0);
    await again.page.getByRole("listitem").getByRole("button").first().click();
    await waitForCanvas(again.page);
    await expect(again.page.getByRole("banner")).toBeVisible();
    await expect(again.page.getByRole("dialog", { name: "Words for Your Pages" })).toHaveCount(0);
  } finally {
    await server.close();
  }
});
