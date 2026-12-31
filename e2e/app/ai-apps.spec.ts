import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { chromium, type Page } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { heroPhoto, SHORT_AI_WAITS } from "@webforge/test-utils";
import { unzipSync } from "fflate";
import { colourReader } from "../drawn-colour.js";
import { aiAppRow } from "./ai-apps-rows.js";
import { editor, showUndoHistoryAtStart } from "./editor.js";
import { fitFaults, fitOf, sizeWindow } from "./fits.js";
import { needsKeychain, type WebforgeApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import { settled } from "./settled.js";
import { openPreview, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// AI apps (F-AI-1, 4.9): off until the person lets them connect; an app paired in AI apps…
// reaches the open site through the MCP server on this computer at its own address, with no key
// (AIA-19), and its changes are undo steps named after it. Removing it cuts it off. Claude Desktop
// connects through the extension AI apps… writes for it (ADR 0021), with nothing to paste. Any
// other program at the server's address is served as Unlisted AI app.

// The Undo History panel shown as the app starts, before the canvas is waited for.
test.use({ launch: { afterStart: showUndoHistoryAtStart } });

/** The fixture's window (test.ts), its app launched and closed for each test. */
let page: Page;

test.beforeEach(({ page: window }) => {
  page = window;
});

const canvas = () => editor(page).canvas;
const dialog = () => page.getByRole("dialog", { name: "AI Apps" });
const step = (label: string) =>
  page.getByRole("list", { name: "Undo History" }).getByRole("button", { name: label });

test("Settings › App opens AI apps over Settings, which stays open under it (#752)", async () => {
  // Its shortcut: on a Mac, Settings… is in the app's menu, not File.
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "AI apps" }).click();
  const open = settings.getByRole("button", { name: "Open AI apps…" });
  await open.focus();
  await page.keyboard.press("Enter");

  // On top, and usable: its controls take clicks and keys, not Settings'.
  await expect(dialog()).toBeVisible();
  const allow = dialog().getByRole("checkbox", { name: "Let AI apps connect" });
  await allow.click();
  await expect(allow).toBeChecked();
  await allow.click();
  await expect(allow).not.toBeChecked();

  // Escape closes AI apps only; Settings is still there, on its AI apps section.
  await page.keyboard.press("Escape");
  await expect(dialog()).toBeHidden();
  await expect(settings).toBeVisible();
  await expect(open).toBeVisible();
});

/** A client connected as an AI app at `address`, as Claude Code or Cursor would. */
async function connect(address: string): Promise<Client> {
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(address)));
  return client;
}

/** A paired app's own address: the server's, with the app's id after it (AIA-19). */
const OWN_ADDRESS = /^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f-]{36}$/;

/** A tool's answer, as the window gave it. */
const answer = (result: unknown) => {
  const [content] = (result as { content: { text: string }[] }).content;
  return JSON.parse(content?.text ?? "null") as {
    status: string;
    data?: { homePageId: string };
    label?: string;
  };
};

/** A brief's answer: `waiting` carries the id to ask `briefStatus` with. */
type BriefAnswer = { status: string; data?: { briefId?: number } };

/**
 * What became of a brief sent with `createSiteFromBrief`, found out as an AI app does: its answer,
 * or, where that's `waiting`, `briefStatus` asked about once a second until it isn't. The request
 * answers `waiting` once the person hasn't decided within `ANSWER_WITHIN_MS` (25 s) of the brief
 * being sent, which includes writing and opening the site: a slow Windows runner went past it
 * (#2032).
 */
async function briefOutcome(client: Client, request: Promise<unknown>): Promise<unknown> {
  const first = answer(await request) as unknown as BriefAnswer;
  if (first.status !== "waiting") return first;
  return briefStatusOnceDecided(client, first.data?.briefId);
}

/** What `briefStatus` says of brief `briefId` once the person has decided, asked once a second. */
async function briefStatusOnceDecided(
  client: Client,
  briefId: number | undefined,
): Promise<unknown> {
  expect(briefId, "a waiting brief's id").toEqual(expect.any(Number));
  let outcome: unknown;
  await expect
    .poll(
      async () => {
        outcome = answer(await client.callTool({ name: "briefStatus", arguments: { briefId } }));
        return (outcome as { status: string }).status;
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .not.toBe("waiting");
  return outcome;
}

test("an AI app paired in AI apps… changes the site, as undo steps named after it, until removed", async ({
  app,
}) => {
  await chooseFromMenu(app, page, "File", "AI Apps…");
  const allow = dialog().getByRole("checkbox", { name: "Let AI apps connect" });
  // Off by default: nothing listens, and nothing can be added.
  await expect(allow).not.toBeChecked();
  await expect(dialog().getByRole("button", { name: "Add AI app" })).toBeDisabled();
  // No address while it's off; once on, the address apps reach it at, under the switch (#1624).
  const line = dialog().getByRole("region", { name: "Address for AI apps" });
  await expect(line).toHaveCount(0);

  await allow.click();
  await expect(line.locator("code")).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  await dialog().getByRole("button", { name: "Add AI app" }).click();
  await dialog().getByRole("radio", { name: "Another app" }).click();
  await dialog().getByRole("textbox", { name: "Name" }).fill("Test client");
  await dialog().getByRole("button", { name: "Add", exact: true }).click();
  const shown = dialog().getByRole("region", { name: "“Test client” is added" });
  await expect(shown.locator("dd code")).toBeVisible();
  const [address = ""] = await shown.locator("dd code").allTextContents();
  // Its own address: the line's, with its id after it, which names its changes (AIA-19).
  expect(address).toMatch(OWN_ADDRESS);
  expect(address.startsWith(`${await line.locator("code").textContent()}/`)).toBe(true);
  await shown.getByRole("button", { name: "Done" }).click();

  const client = await connect(address);
  const tools = (await client.listTools()).tools.map((tool) => tool.name);
  expect(tools).toEqual(expect.arrayContaining(["outline", "addNode", "runSiteCheck"]));
  const outline = answer(await client.callTool({ name: "outline", arguments: {} }));
  const added = answer(
    await client.callTool({
      name: "addNode",
      arguments: {
        location: { kind: "page", pageId: outline.data?.homePageId },
        type: "Hero",
        values: { title: "Fresh bread every morning" },
        index: 0,
      },
    }),
  );
  expect(added).toMatchObject({ status: "done", label: "AI (Test client): Added Hero" });
  // Connected, as AI apps says; with it closed, the step and the title bar's sign show.
  await expect(dialog().getByText("Connected", { exact: true })).toBeVisible();
  await dialog().getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(canvas().getByText("Fresh bread every morning")).toBeVisible();
  await expect(step("AI (Test client): Added Hero")).toBeVisible();
  // The sign looks again as AI apps closes (#1615); in case that look is lost, its next regular
  // one, 5 s later (INDICATOR_EVERY_MS), with room for a slow runner.
  await expect(
    page.getByRole("button", { name: "Connected AI apps: Test client. Open AI apps." }),
  ).toBeVisible();

  // Its change undoes as any other.
  await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(canvas().getByText("Fresh bread every morning")).toHaveCount(0);

  // Removed, it's cut off: its connection, and its address answers that it isn't paired.
  await chooseFromMenu(app, page, "File", "AI Apps…");
  await dialog().getByRole("button", { name: "Remove “Test client”" }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Remove",
    "The question “Remove Test client?”",
  );
  await expect(dialog().getByText("No AI apps yet.")).toBeVisible();
  await expect(client.callTool({ name: "outline", arguments: {} })).rejects.toThrow();
  await expect(connect(address)).rejects.toThrow();
});

test("a program at the server's address, with no app's own, is served as Unlisted AI app (AIA-19)", async ({
  app,
}) => {
  await chooseFromMenu(app, page, "File", "AI Apps…");
  const allow = dialog().getByRole("checkbox", { name: "Let AI apps connect" });
  await allow.click();
  const line = dialog().getByRole("region", { name: "Address for AI apps" });
  await expect(line.locator("code")).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  const address = (await line.locator("code").textContent()) ?? "";
  await dialog().getByRole("button", { name: "Close", exact: true }).first().click();

  // Nothing added, and no key: it connects all the same, as the product owner chose (#2653).
  const client = await connect(address);
  try {
    const outline = answer(await client.callTool({ name: "outline", arguments: {} }));
    const added = answer(
      await client.callTool({
        name: "addNode",
        arguments: {
          location: { kind: "page", pageId: outline.data?.homePageId },
          type: "Hero",
          values: { title: "Fresh bread every morning" },
          index: 0,
        },
      }),
    );
    // Named so in Undo History, and in the title bar while it's connected ("Yes, show it").
    expect(added).toMatchObject({ status: "done", label: "AI (Unlisted AI app): Added Hero" });
    await expect(step("AI (Unlisted AI app): Added Hero")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Connected AI apps: Unlisted AI app. Open AI apps." }),
    ).toBeVisible();
  } finally {
    await client.close();
  }
});

test("Claude Desktop connects through the extension AI apps… writes, with nothing to paste", async ({
  app,
  folder,
}) => {
  needsKeychain(
    "Claude Desktop's server proof is kept in the OS keychain, Windows' and macOS's (ADR 0006 §5, ADR 0021)",
  );
  // What Install in Claude Desktop opens, instead of opening it: Claude Desktop is this test.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    Object.assign(shell, {
      openPath: async (path: string) => {
        opened.push(path);
        return "";
      },
    });
  });
  await chooseFromMenu(app, page, "File", "AI Apps…");
  await dialog().getByRole("checkbox", { name: "Let AI apps connect" }).click();
  await dialog().getByRole("button", { name: "Add AI app" }).click();
  // Claude Desktop is the first choice, named so.
  await expect(dialog().getByRole("textbox", { name: "Name" })).toHaveValue("Claude Desktop");
  await dialog().getByRole("button", { name: "Add", exact: true }).click();
  const shown = dialog().getByRole("region", { name: "“Claude Desktop” is added" });
  // Shown once its proof is in the keychain, which can take a moment. No key to copy (AIA-19).
  await shown.getByRole("button", { name: "Install in Claude Desktop" }).click();
  await expect(shown.getByText(/Claude Desktop is opening the extension/)).toBeVisible();
  const [file] = await app.evaluate(() =>
    (globalThis as unknown as { opened: string[] }).opened.slice(),
  );
  if (file === undefined) throw new Error("no extension opened");
  expect(file).toMatch(/\.mcpb$/);

  // Installed as Claude Desktop installs it: unpacked, and run, with nothing to paste.
  const installed = join(folder, "extension");
  mkdirSync(installed);
  for (const [name, bytes] of Object.entries(unzipSync(readFileSync(file)))) {
    mkdirSync(dirname(join(installed, name)), { recursive: true });
    writeFileSync(join(installed, name), bytes);
  }
  const manifest = JSON.parse(readFileSync(join(installed, "manifest.json"), "utf8")) as {
    server: { mcp_config: { args: string[]; env: Record<string, string> } };
    user_config?: unknown;
  };
  // No setting to fill in: installing it is one step (AIA-19).
  expect(manifest.user_config).toBeUndefined();
  // What Claude Desktop runs: the manifest's command, with the folder filled in.
  const { mcp_config: config } = manifest.server;
  const fill = (value: string) =>
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest's placeholder, filled in as Claude Desktop does.
    value.replaceAll("${__dirname}", installed);
  const client = new Client({ name: "claude-ai", version: "1" });
  await client.connect(
    new StdioClientTransport({
      // Claude Desktop's own Node.js; here, the one running the tests.
      command: process.execPath,
      args: config.args.map(fill),
      env: Object.fromEntries(
        Object.entries(config.env).map(([name, value]) => [name, fill(value)]),
      ),
    }),
  );
  try {
    const outline = answer(await client.callTool({ name: "outline", arguments: {} }));
    const added = answer(
      await client.callTool({
        name: "addNode",
        arguments: {
          location: { kind: "page", pageId: outline.data?.homePageId },
          type: "Hero",
          values: { title: "Fresh bread every morning" },
          index: 0,
        },
      }),
    );
    expect(added).toMatchObject({ status: "done", label: "AI (Claude Desktop): Added Hero" });
    await expect(dialog().getByText("Connected", { exact: true })).toBeVisible();
  } finally {
    await client.close();
  }

  // Removed, its extension goes with it.
  await shown.getByRole("button", { name: "Done" }).click();
  await dialog().getByRole("button", { name: "Remove “Claude Desktop”…" }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Remove",
    "The question “Remove Claude Desktop?”",
  );
  await expect(dialog().getByText("No AI apps yet.")).toBeVisible();
  expect(existsSync(file)).toBe(false);
});

/** Adds the app chosen in *Which app?* by `choice`, under the name offered, and shows its setup. */
async function addFromChoice(app: WebforgeApp, choice: string, name: string) {
  await chooseFromMenu(app, page, "File", "AI Apps…");
  const allow = dialog().getByRole("checkbox", { name: "Let AI apps connect" });
  if (!(await allow.isChecked())) await allow.click();
  await dialog().getByRole("button", { name: "Add AI app" }).click();
  await dialog().getByRole("radio", { name: choice }).click();
  await expect(dialog().getByRole("textbox", { name: "Name" })).toHaveValue(name);
  await dialog().getByRole("button", { name: "Add", exact: true }).click();
  const shown = dialog().getByRole("region", { name: `“${name}” is added` });
  await expect(shown).toBeVisible();
  return shown;
}

test("VS Code installs through its link, at its own address, and connects with no key (5.13, AIA-19)", async ({
  app,
}) => {
  // What Install in VS Code opens, instead of opening it: VS Code is this test.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    Object.assign(shell, {
      openExternal: async (url: string) => {
        opened.push(url);
      },
    });
  });
  const shown = await addFromChoice(app, "VS Code (GitHub Copilot)", "VS Code");
  await shown.getByRole("button", { name: "Install in VS Code" }).click();
  await expect(shown.getByText(/VS Code is opening/)).toBeVisible();

  const opened = await app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []);
  expect(opened).toHaveLength(1);
  const [link = ""] = opened;
  expect(link).toMatch(/^vscode:mcp\/install\?/);
  const server = JSON.parse(decodeURIComponent(link.slice(link.indexOf("?") + 1))) as unknown;
  // Its own address, and nothing to ask for (AIA-19).
  expect(server).toEqual({
    name: "webforge",
    type: "http",
    url: expect.stringMatching(OWN_ADDRESS),
  });
  const client = await connect((server as { url: string }).url);
  expect((await client.listTools()).tools.length).toBeGreaterThan(0);
  await expect(dialog().getByText("Connected", { exact: true })).toBeVisible();
  await client.close();
});

test("Claude Code's command adds its own address, and it connects with no key (5.13, AIA-19)", async ({
  app,
}) => {
  const shown = await addFromChoice(app, "Claude Code", "Claude Code");
  // Its two steps (#1245): the add command, then starting Claude Code; one command, no key.
  const commands = await shown.locator("ol code").allTextContents();
  expect(commands).toHaveLength(1);
  const [, url = ""] =
    /^claude mcp add --transport http --scope user webforge (\S+)$/.exec(commands[0] ?? "") ?? [];
  expect(url).toMatch(OWN_ADDRESS);
  const client = await connect(url);
  expect((await client.listTools()).tools.length).toBeGreaterThan(0);
  await expect(dialog().getByText("Connected", { exact: true })).toBeVisible();
  await client.close();

  // Once its setup is done, its row keeps its address, to copy again (#2665).
  await shown.getByRole("button", { name: "Done" }).click();
  const row = aiAppRow(dialog(), "Claude Code");
  await expect(row.locator("dd code")).toHaveText(url);
  await row.getByRole("button", { name: "Copy this app's address: Claude Code" }).click();
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(url);
  await expect(row.getByRole("button", { name: "Copied" })).toBeVisible();
});

// A long name, at the smallest window and at 125% text (#2665, #2678; UI rules §1): the row's
// Remove wraps inside its row, at most half of it, and AI Apps stays inside the window with nothing
// scrolling sideways.
test("a long app name wraps in its row and in its Remove, at 960 × 600 and at 125% text", async ({
  app,
}) => {
  const name = "Claude Code on the studio laptop in the back office beside the till";
  await pairAnotherApp(app, name);
  for (const zoom of [1, 1.25]) {
    // Sized with AI Apps closed: View's zoom keys don't reach a dialog's fields.
    await sizeWindow(app, page, { width: 960, height: 600, zoom });
    await chooseFromMenu(app, page, "File", "AI Apps…");
    const row = aiAppRow(dialog(), name).locator("> div").first();
    const remove = row.getByRole("button", { name: `Remove “${name}”` });
    // Read once AI Apps has settled (anti-pattern 19): it opens zooming in from 95%.
    const removeBox = await settled(remove, "AI Apps' Remove for the long name");
    const rowBox = await row.boundingBox();
    if (rowBox === null) {
      throw new Error(`AI Apps' row for the long name isn't drawn at zoom ${zoom}`);
    }
    // Wrapped: taller than its one-line minimum.
    const minHeight = await remove.evaluate((button) =>
      parseFloat(getComputedStyle(button).minHeight),
    );
    expect(removeBox.height, `Remove's height at zoom ${zoom}`).toBeGreaterThan(minHeight * 1.5);
    // Inside its row, at most half of it.
    expect(removeBox.x).toBeGreaterThanOrEqual(rowBox.x - 0.5);
    expect(removeBox.x + removeBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
    expect(removeBox.width).toBeLessThanOrEqual(rowBox.width / 2 + 0.5);
    // AI Apps inside the window and below the title bar, nothing in it scrolling sideways: dialog-fit's
    // rules 2 and 3.
    expect(fitFaults(await fitOf(dialog()), [2, 3]), `at zoom ${zoom}`).toEqual([]);
    await dialog().getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(dialog()).toHaveCount(0);
  }
});

/** Adds "Another app" called `name` in AI apps…, turned on: its own address. */
async function pairAnotherApp(app: WebforgeApp, name: string): Promise<{ address: string }> {
  await chooseFromMenu(app, page, "File", "AI Apps…");
  const allow = dialog().getByRole("checkbox", { name: "Let AI apps connect" });
  if (!(await allow.isChecked())) await allow.click();
  await dialog().getByRole("button", { name: "Add AI app" }).click();
  await dialog().getByRole("radio", { name: "Another app" }).click();
  await dialog().getByRole("textbox", { name: "Name" }).fill(name);
  await dialog().getByRole("button", { name: "Add", exact: true }).click();
  const shown = dialog().getByRole("region", { name: `“${name}” is added` });
  await expect(shown.locator("dd code")).toBeVisible();
  const [address = ""] = await shown.locator("dd code").allTextContents();
  await shown.getByRole("button", { name: "Done" }).click();
  await dialog().getByRole("button", { name: "Close", exact: true }).first().click();
  return { address };
}

test("an AI app's brief opens the quick start filled in; Create makes the site, closing it nothing (4.12a)", async ({
  app,
  folder,
}) => {
  // A brief left open for the request's 25 s, to answer `waiting` (#2032).
  test.setTimeout(120_000);
  const { address } = await pairAnotherApp(app, "Test client");
  const client = await connect(address);
  try {
    await stubFileDialogs(app, join(folder, "Rapidfix.wforge"));
    const brief = {
      businessType: "trades",
      businessKind: "AutoRepair",
      name: "Rapidfix Vehicle Repair",
      whatYouDo: "Servicing, MOTs and repairs",
      styleBrief: "Bold and simple, for drivers in a hurry. Nothing fussy.",
      colours: { colour: "#c62828" },
    };
    await sizeWindow(app, page, { width: 960, height: 600 });
    // What the brief offers to choose from needs no site.
    const choices = answer(
      await client.callTool({ name: "siteChoices", arguments: {} }),
    ) as unknown as {
      data: { businessTypes: { type: string; kinds: { kind: string }[] }[] };
    };
    expect(
      choices.data.businessTypes
        .find(({ type }) => type === "trades")
        ?.kinds.map(({ kind }) => kind),
    ).toContain("AutoRepair");

    // Nothing is made until the person clicks Create site, on the quick start the brief filled in.
    const created = client.callTool({ name: "createSiteFromBrief", arguments: brief }, undefined, {
      timeout: 120_000,
    });
    const quickStart = page.getByRole("dialog", { name: "Start a site" });
    await expect(quickStart.getByRole("button", { name: "Create site" })).toBeVisible();
    // The style brief it gave (#2773) is in view as the step opens, in the smallest window: its
    // label, its first lines and its help. The person changes it, and the site keeps their words.
    const styleBrief = quickStart.getByRole("textbox", { name: /^Style brief/ });
    await expect(styleBrief).toHaveValue(brief.styleBrief);
    for (const part of [
      quickStart.getByText(/^Style brief/),
      styleBrief,
      quickStart.getByText(/^The AI app wrote this/),
    ]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    expect(fitFaults(await fitOf(quickStart), [2, 3])).toEqual([]);
    await styleBrief.fill("Calm and simple.");
    await quickStart.getByRole("button", { name: "Create site" }).click();
    expect(await briefOutcome(client, created)).toEqual({
      status: "done",
      data: { created: true, name: "Rapidfix Vehicle Repair" },
    });
    await waitForCanvas(page);
    const settings = (await page.evaluate(() =>
      (
        window as unknown as {
          webforge: { project: { readSite(): Promise<{ site: { settings: unknown } }> } };
        }
      ).webforge.project.readSite(),
    )) as { site: { settings: { general: Record<string, unknown> } } };
    expect(settings.site.settings.general).toMatchObject({
      name: "Rapidfix Vehicle Repair",
      businessType: "trades",
      businessKind: "AutoRepair",
      styleBrief: "Calm and simple.",
    });

    // Another, left open past the request's wait (`ANSWER_WITHIN_MS`, 25 s): the app is answered
    // `waiting` with the brief's id, and the quick start stays open. Closed, it's declined, nothing
    // is made, and `briefStatus` tells the app so, as an app that asks again finds out (#2032).
    const declined = client.callTool(
      { name: "createSiteFromBrief", arguments: { ...brief, name: "Elsewhere" } },
      undefined,
      { timeout: 120_000 },
    );
    await expect(quickStart.getByRole("button", { name: "Cancel" })).toBeVisible();
    const waited = answer(await declined) as unknown as BriefAnswer;
    expect(waited).toMatchObject({ status: "waiting", data: { briefId: expect.any(Number) } });
    await expect(quickStart.getByRole("button", { name: "Cancel" })).toBeVisible();
    await quickStart.getByRole("button", { name: "Cancel" }).click();
    expect(await briefStatusOnceDecided(client, waited.data?.briefId)).toMatchObject({
      status: "declined",
    });
    await expect(quickStart).toHaveCount(0);
  } finally {
    await client.close();
  }
});

test("an AI app asks for images with its reason; the person chooses them in Add files (4.12b)", async ({
  app,
  folder,
}) => {
  const { address } = await pairAnotherApp(app, "Test client");
  const client = await connect(address);
  try {
    const photo = join(folder, "Workshop.jpg");
    writeFileSync(photo, heroPhoto());
    await stubFileDialogs(app, photo);
    const asked = page.getByRole("alertdialog", {
      name: "Test client asks you to add images or files",
    });

    // Add Files…: the file the person chooses, by its id, and Media lists it.
    const request = client.callTool({
      name: "requestMedia",
      arguments: { reason: "Photos of your workshop" },
    });
    await expect(asked.getByText("Its reason: “Photos of your workshop”")).toBeVisible();
    await answerQuestion(asked, "Add Files…", "The request for files");
    const added = answer(await request) as unknown as {
      status: string;
      data: { added: { id: string; fileName: string; kind: string }[] };
    };
    expect(added).toMatchObject({
      status: "done",
      data: { added: [{ fileName: "Workshop.jpg", kind: "image" }] },
    });
    const media = answer(await client.callTool({ name: "media", arguments: {} })) as unknown as {
      data: { id: string; fileName: string; width: number }[];
    };
    expect(media.data).toEqual([
      expect.objectContaining({ id: added.data.added[0]?.id, fileName: "Workshop.jpg" }),
    ]);
    // Its main colours, read from its thumbnail in the window: never the picture (#1373).
    const colours = answer(
      await client.callTool({
        name: "pictureColours",
        arguments: { mediaId: added.data.added[0]?.id },
      }),
    ) as unknown as { status: string; data: { colours: { hex: string; share: number }[] } };
    expect(colours.status).toBe("done");
    expect(colours.data.colours.length).toBeGreaterThan(0);
    expect(colours.data.colours[0]?.hex).toMatch(/^#[0-9a-f]{6}$/);
    // The person's own step: it undoes as any other.
    await expect(step("Added image “Workshop.jpg”")).toBeVisible();

    // The logo, from that picture (UA-8): asked, naming it, and showing its thumbnail small.
    const logo = client.callTool({
      name: "updateSettings",
      arguments: { general: { logo: added.data.added[0]?.id } },
    });
    const allowLogo = page.getByRole("alertdialog", {
      name: "Allow Test client to Change Site Settings: General?",
    });
    await expect(allowLogo).toContainText("Logo: from none to the image “Workshop.jpg”.");
    await expect(allowLogo.locator("figcaption")).toHaveText("Logo");
    const thumbnail = allowLogo.locator("figure img");
    // Drawn from Media's thumbnail, not a broken picture.
    await expect
      .poll(() => thumbnail.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    await answerQuestion(allowLogo, "Allow", "The question to allow the logo", { exact: true });
    expect(answer(await logo)).toMatchObject({ status: "done" });
    expect(answer(await client.callTool({ name: "settings", arguments: {} }))).toMatchObject({
      data: { general: { logo: added.data.added[0]?.id } },
    });

    // Not now: nothing more is added, and the app is told; as after any decline, it waits.
    const notNow = client.callTool({
      name: "requestMedia",
      arguments: { reason: "Photos of your team" },
    });
    await expect(asked.getByText("Its reason: “Photos of your team”")).toBeVisible();
    await answerQuestion(asked, "Not Now", "The request for files");
    expect(answer(await notNow)).toMatchObject({ status: "declined" });
    expect(
      answer(await client.callTool({ name: "requestMedia", arguments: { reason: "Photos" } })),
    ).toMatchObject({ status: "busy" });
    expect(answer(await client.callTool({ name: "media", arguments: {} }))).toMatchObject({
      data: [expect.objectContaining({ fileName: "Workshop.jpg" })],
    });
  } finally {
    await client.close();
  }
});

test.describe("an AI app's timeouts, short enough to wait out (#3084)", () => {
  // Past main's limit for a command and the client's, as the trial's three minutes were.
  test.use({
    launch: {
      afterStart: showUndoHistoryAtStart,
      env: { WEBFORGE_E2E_AI_COMMAND_WAIT: String(SHORT_AI_WAITS.commandMs) },
    },
  });

  test("files chosen in Add files after an app's timeouts still reach it, through mediaStatus (#1252)", async ({
    app,
    folder,
  }) => {
    // It waits most of the usual minute on purpose, whatever the runner's speed.
    test.setTimeout(120_000);
    const { address } = await pairAnotherApp(app, "Test client");
    const client = await connect(address);
    try {
      const photo = join(folder, "Workshop.jpg");
      writeFileSync(photo, heroPhoto());
      // Add files stays open until the test closes it, as a person choosing pictures keeps it.
      await app.evaluate(({ dialog }, path) => {
        Object.assign(dialog, {
          showOpenDialog: () =>
            new Promise((resolve) => {
              Object.assign(globalThis, {
                closeAddFiles: () => resolve({ canceled: false, filePaths: [path] }),
              });
            }),
        });
      }, photo);
      const asked = page.getByRole("alertdialog", {
        name: "Test client asks you to add images or files",
      });

      const started = Date.now();
      const request = client.callTool(
        { name: "requestMedia", arguments: { reason: "Photos of your workshop" } },
        undefined,
        {
          timeout: shortLimit(
            SHORT_AI_WAITS.clientMs,
            "the client's limit, which the test outwaits",
          ),
        },
      );
      await answerQuestion(asked, "Add Files…", "The request for files");
      // Within the client's limit: waiting, with the request's id.
      const waiting = answer(await request) as unknown as {
        status: string;
        data: { requestId: number };
      };
      expect(waiting).toMatchObject({ status: "waiting", data: { requestId: expect.any(Number) } });
      const { requestId } = waiting.data;
      // Asked again meanwhile: the same request, still open, not "busy".
      expect(
        answer(await client.callTool({ name: "requestMedia", arguments: { reason: "Photos" } })),
      ).toMatchObject({ status: "waiting", data: { requestId } });
      expect(
        answer(await client.callTool({ name: "mediaStatus", arguments: { requestId } })),
      ).toMatchObject({ status: "waiting" });

      // The person chooses after the old timeouts: the file still reaches the app.
      // Time itself is what's tested here: no event marks the old timeouts passing.
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, SHORT_AI_WAITS.chosenMs - (Date.now() - started))),
      );
      await app.evaluate(() =>
        (globalThis as unknown as { closeAddFiles(): void }).closeAddFiles(),
      );
      await expect(step("Added image “Workshop.jpg”")).toBeVisible();
      expect(
        answer(await client.callTool({ name: "mediaStatus", arguments: { requestId } })),
      ).toMatchObject({
        status: "done",
        data: { added: [{ fileName: "Workshop.jpg", kind: "image" }] },
      });
    } finally {
      await client.close();
    }
  });
});

/** What the garage's owner asks for in product/16's prompt, as its brief. */
const RAPIDFIX = {
  businessType: "trades",
  businessKind: "AutoRepair",
  name: "Rapidfix Vehicle Repair",
  whatYouDo: "MOTs, car repair and a bodyshop",
  colours: { colour: "#c62828" },
  phone: "0113 496 0123",
  email: "hello@rapidfix.example",
  address: "12 Station Road, Leeds LS11 5AB",
};

/** The colour `css` is drawn in, as red, green and blue from 0 to 255. */
const drawn = async (site: Page, css: string) => {
  const reader = await colourReader(site);
  return site.evaluate(
    ({ read, colour }) => {
      const probe = document.createElement("div");
      probe.style.color = colour;
      document.body.append(probe);
      const [r, g, b] = read(getComputedStyle(probe).color);
      probe.remove();
      return { r, g, b };
    },
    { read: reader, colour: css },
  );
};

test("Rapidfix: an AI app builds a garage's site from a brief and one plan, with its refusals (4.12b, AIB-9)", async ({
  app,
  folder,
}) => {
  test.setTimeout(300_000);
  const { address } = await pairAnotherApp(app, "Test client");
  const client = await connect(address);
  // The preview opens in the test's browser, not the person's.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    Object.assign(shell, {
      openExternal: async (url: string) => {
        opened.push(url);
      },
    });
  });
  const browser = await chromium.launch();
  try {
    await stubFileDialogs(app, join(folder, "Rapidfix.wforge"));

    // The prompt the person starts from, with their description.
    const prompt = await client.getPrompt({
      name: "build-site-from-description",
      arguments: {
        description: "A site for my garage, Rapidfix Vehicle Repair, in red and white.",
      },
    });
    expect(JSON.stringify(prompt.messages)).toContain("createSiteFromBrief");

    // 1. The brief: the person checks it and clicks Create site.
    const created = client.callTool(
      { name: "createSiteFromBrief", arguments: RAPIDFIX },
      undefined,
      { timeout: 120_000 },
    );
    const quickStart = page.getByRole("dialog", { name: "Start a site" });
    await quickStart.getByRole("button", { name: "Create site" }).click();
    // Made, and named as the brief named it, however long writing it took (#2032); then opened,
    // before the plan works on it.
    expect(await briefOutcome(client, created)).toEqual({
      status: "done",
      data: { created: true, name: RAPIDFIX.name },
    });
    await waitForCanvas(page);
    await editor(page).left.getByRole("tab", { name: "Undo History" }).click();

    // 2. What it has: the pages, by title.
    const outline = answer(
      await client.callTool({ name: "outline", arguments: {} }),
    ) as unknown as {
      data: { pages: { id: string; title: string }[] };
    };
    const pageId = (title: string) => {
      const found = outline.data.pages.find((each) => each.title === title);
      if (found === undefined) throw new Error(`no ${title} page`);
      return found.id;
    };
    const services = { kind: "page", pageId: pageId("Services") };
    const contact = { kind: "page", pageId: pageId("Contact") };

    // A plan with one command that can't be done changes nothing, and asks nothing.
    const bad = answer(
      await client.callTool({
        name: "plan",
        arguments: {
          title: "Build it",
          commands: [
            { name: "addPage", input: { title: "MOTs" } },
            { name: "addNode", input: { location: contact, type: "Carousel3000" } },
          ],
        },
      }),
    ) as unknown as { status: string; message: string };
    expect(bad.status).toBe("invalid");
    expect(bad.message).toMatch(/^Command 2 \(addNode\): .* Nothing changed\.$/);

    // 3. The build, as one plan: three services, and the map.
    const title = (nodeId: string, text: string) => ({
      name: "editText",
      input: { location: services, nodeId, field: "title", text },
    });
    const build = client.callTool(
      {
        name: "plan",
        arguments: {
          title: "Build the Rapidfix site",
          commands: [
            title("service-0", "MOTs"),
            title("service-1", "Car repair"),
            title("service-2", "Bodyshop"),
            ...["service-3", "service-4", "service-5"].map((nodeId) => ({
              name: "removeNode",
              input: { location: services, nodeId },
            })),
            {
              name: "addNode",
              input: {
                location: contact,
                type: "Map",
                values: { title: "Find the garage", address: RAPIDFIX.address },
                index: 1,
              },
            },
          ],
        },
      },
      undefined,
      { timeout: 120_000 },
    );
    const allow = page.getByRole("alertdialog", {
      name: "Allow Test client to make these changes: Build the Rapidfix site?",
    });
    await expect(allow).toContainText(
      "Sections and elements: 1 added, 3 changed, 0 moved, 3 removed.",
    );
    // Allow alone: a paired app's question also offers to let it work without asking (5.35).
    await answerQuestion(allow, "Allow", "The question to allow the site's build", { exact: true });
    expect(answer(await build)).toEqual({
      status: "done",
      label: "AI (Test client): Build the Rapidfix site",
    });
    await expect(step("AI (Test client): Build the Rapidfix site")).toHaveCount(1);

    // 4. Site Check: the template's pictures are still there, for the app to ask about.
    const check = answer(
      await client.callTool({ name: "runSiteCheck", arguments: {} }),
    ) as unknown as { data: { found: { rule: string }[] } };
    expect(check.data.found.map(({ rule }) => rule)).toContain("templateImages");

    // 5. The preview: the site as visitors will see it.
    expect(answer(await client.callTool({ name: "openPreview", arguments: {} }))).toMatchObject({
      data: { opened: true },
    });
    const opened = () =>
      app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.slice());
    await expect.poll(opened).toHaveLength(1);
    const [home = ""] = await opened();
    const site = await browser.newPage();
    await openPreview(site, home);
    // The name everywhere: the Header, and the page's title.
    await expect(site.getByRole("banner")).toContainText(RAPIDFIX.name);
    await expect(site).toHaveTitle(new RegExp(RAPIDFIX.name));
    // Red buttons, from the brief's brand colour.
    const brand = await drawn(site, "var(--color-primary)");
    expect(brand.r).toBeGreaterThan(150);
    expect(brand.g).toBeLessThan(90);
    expect(brand.b).toBeLessThan(90);

    await openPreview(site, home.replace(/index\.html$/, "services.html"));
    // The page's first section, the services: the prices below it have headings of their own.
    // Its title is the page's <h1>, so its services' titles are <h2>, one level under it (#1922).
    const offered = site.getByRole("main").locator("section").first();
    await expect(offered.getByRole("heading", { level: 2 })).toHaveText([
      "MOTs",
      "Car repair",
      "Bodyshop",
    ]);

    await openPreview(site, home.replace(/index\.html$/, "contact.html"));
    const main = site.getByRole("main");
    await expect(main).toContainText("Find the garage");
    await expect(main).toContainText(RAPIDFIX.address);
    await expect(main).toContainText(RAPIDFIX.phone);
    await expect(main).toContainText(RAPIDFIX.email);

    // One Undo takes the whole build back.
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    const tree = answer(
      await client.callTool({ name: "pageTree", arguments: { location: services } }),
    ) as unknown as { data: { slots?: { items?: unknown[] } }[] };
    expect(tree.data[0]?.slots?.items).toHaveLength(6);
    const contactTree = answer(
      await client.callTool({ name: "pageTree", arguments: { location: contact } }),
    ) as unknown as { data: { type: string }[] };
    expect(contactTree.data.map(({ type }) => type)).not.toContain("Map");

    // Content mode: a plan holding a new section is refused whole.
    await page.getByRole("radio", { name: "Content" }).click();
    expect(
      answer(
        await client.callTool({
          name: "plan",
          arguments: {
            title: "More",
            commands: [
              title("service-0", "MOT testing"),
              { name: "addNode", input: { location: contact, type: "Map" } },
            ],
          },
        }),
      ),
    ).toMatchObject({ status: "refused" });
    await expect(step("AI (Test client): More")).toHaveCount(0);
    await page.getByRole("radio", { name: "Design" }).click();

    // A brief the person closes makes no site: the garage's stays open.
    const declined = client.callTool(
      { name: "createSiteFromBrief", arguments: { ...RAPIDFIX, name: "Rapidfix Two" } },
      undefined,
      { timeout: 120_000 },
    );
    await quickStart.getByRole("button", { name: "Cancel" }).click();
    expect(await briefOutcome(client, declined)).toMatchObject({ status: "declined" });
    expect(answer(await client.callTool({ name: "outline", arguments: {} }))).toMatchObject({
      data: { name: RAPIDFIX.name },
    });
  } finally {
    await browser.close();
    await client.close();
  }
});
