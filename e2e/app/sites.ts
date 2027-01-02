import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { findNode, type NodeDoc, type PageId, type SiteDoc } from "@webforge/model";
import { OPEN_WAIT, timeForRun } from "./budget.js";
import { expectGone } from "./gone.js";
import type { WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";

type ProjectSummary = {
  sessionId: string;
  name: string;
  fileName: string;
  formatVersion: number;
  syncService: string | null;
};

/** The parts of `window.webforge` the site tests call (the renderer's global, seen from tests). */
export type RendererWindow = {
  webforge: {
    project: {
      create(request: { name: string; theme: string; template?: string }): Promise<unknown>;
      open(): Promise<unknown>;
      getCurrent(): Promise<ProjectSummary | null>;
      readSite(): Promise<unknown>;
      commit(sessionId: string, changes: readonly unknown[]): Promise<unknown>;
    };
    /** The person's preferences: only the part a test reads (the tour's state, 5.4a). */
    prefs: {
      get(): Promise<{ onboarding: { tour: string; tipsSeen: string[]; showTips: boolean } }>;
    };
    /** Whether the app closed unexpectedly since the person was told (#1733). */
    app: {
      hasCrashNotice(): Promise<boolean>;
    };
  };
};

/** The open site as last saved. */
export const readSite = (page: Page) =>
  page.evaluate(async () => {
    const { project } = (window as unknown as RendererWindow).webforge;
    return ((await project.readSite()) as { site?: SiteDoc }).site;
  });

/** The props of element `id` in the open site as last saved, on whichever page it's on. */
export async function savedProps(page: Page, id: string): Promise<NodeDoc["props"] | undefined> {
  const pages = Object.values((await readSite(page))?.pages ?? {});
  const nodes = pages.flatMap((each) => each.doc.content);
  return findNode(nodes, (node) => node.props.id === id)?.props;
}

/**
 * Makes the main process's native open dialog answer with `opened`, and its save dialog with `saved`
 * (the same file unless given), instead of showing up. The app looks the dialog functions up at call time, so replacing them works.
 */
export async function stubFileDialogs(
  app: ElectronApplication,
  opened: string,
  saved = opened,
): Promise<void> {
  await app.evaluate(
    ({ dialog }, paths) => {
      Object.assign(dialog, {
        showSaveDialog: async () => ({ canceled: false, filePath: paths.saved }),
        showOpenDialog: async () => ({ canceled: false, filePaths: [paths.opened] }),
      });
    },
    { opened, saved },
  );
}

/** Answers the question an export or Preview asks first about the site's code (#649). */
async function answerAboutCode(page: Page, answer: "Keep the code" | "Leave it out") {
  const asked = page.getByRole("alertdialog", {
    name: "This site contains code that will run for your visitors",
  });
  await answerQuestion(asked, answer, "The question about the site's code");
}

/**
 * Starts File → Export Site… as the person does (3.3): past the web address prompt when it's asked,
 * with the export dialog as it opens. A site whose code its owner hasn't confirmed asks about it
 * first (#649): `code` is the answer.
 */
export async function beginExport(
  page: Page,
  code?: "Keep the code" | "Leave it out",
): Promise<void> {
  await page.getByRole("banner").getByRole("button", { name: "Export", exact: true }).click();
  if (code !== undefined) await answerAboutCode(page, code);
  const prompt = page.getByRole("alertdialog", { name: "Add your site's web address?" });
  const options = page.getByRole("dialog", { name: "Export Site" });
  await expect(prompt.or(options)).toBeVisible();
  if (await prompt.isVisible()) {
    await answerQuestion(prompt, "Export without it", "The question for the web address");
  }
  await options.getByRole("button", { name: "Export…" }).click();
}

/** {@link beginExport}, until the report shows. Gives the report's text, and closes it. */
export async function exportFromEditor(
  page: Page,
  longest = OPEN_WAIT,
  code?: "Keep the code" | "Leave it out",
): Promise<string> {
  await beginExport(page, code);
  const report = page.getByRole("dialog", { name: "Site exported" });
  await expect(report).toBeVisible({ timeout: Math.max(OPEN_WAIT, longest) });
  const text = (await report.textContent()) ?? "";
  await report.getByRole("button", { name: "Done" }).click();
  await expect(report).toBeHidden();
  return text;
}

/**
 * Opens the site with the title bar's Preview, in `app`'s window `page`; the first address Preview
 * asks the system to open, caught instead of opened in the default browser. The poll fails if two
 * come before it reads one; one asked for later isn't seen. `code` answers the question a site with
 * code its owner hasn't confirmed asks first.
 */
export async function previewAddress(
  app: ElectronApplication,
  page: Page,
  code?: "Keep the code" | "Leave it out",
): Promise<string> {
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    Object.assign(shell, {
      openExternal: async (url: string) => {
        opened.push(url);
      },
    });
  });
  const opened = () =>
    app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.slice());
  await page.getByRole("banner").getByRole("button", { name: "Preview", exact: true }).click();
  if (code !== undefined) await answerAboutCode(page, code);
  await expect.poll(opened).toHaveLength(1);
  return (await opened())[0] ?? "";
}

/**
 * Opens the preview server's `url` in a browser's `site` page, once more if Windows had no socket
 * buffer free for the connection (WSAENOBUFS, `net::ERR_NO_BUFFER_SPACE`). That happened once on
 * CI's busy runner (#678), 50 ms after the same server had answered: the connection fails in the
 * operating system, before it reaches the server, so it says nothing about the app.
 */
export async function openPreview(site: Page, url: string): ReturnType<Page["goto"]> {
  try {
    return await site.goto(url);
  } catch (error) {
    if (!String(error).includes("net::ERR_NO_BUFFER_SPACE")) throw error;
    return site.goto(url);
  }
}

/**
 * Closes the site open in the editor with File › Close Site, and waits for the start screen: the
 * last save comes first, then the home page's picture for the Recent list, each of which may take
 * 5 s.
 */
export async function closeSite(app: ElectronApplication, page: Page): Promise<void> {
  await chooseFromMenu(app, page, "File", "Close Site");
  await expect(
    page.getByRole("heading", { name: "Get started" }),
    "File › Close Site shows the start screen, asking nothing",
  ).toBeVisible({ timeout: timeForRun(OPEN_WAIT) });
}

/**
 * Adds a blank page from the Site tab, which must be showing, and goes to it: named `name`, or as
 * the dialog names it.
 */
export async function addBlankPage(page: Page, name?: string): Promise<void> {
  await page.getByRole("button", { name: "Add Page" }).click();
  await page.getByRole("menuitem", { name: "Blank Page…" }).click();
  const dialog = page.getByRole("dialog");
  if (name !== undefined) await dialog.getByRole("textbox", { name: "Page name" }).fill(name);
  await dialog.getByRole("button", { name: "Add Page" }).click();
}

/** Asks for a version of the site named `name`, by its shortcut, and gives the dialog that saves it. */
export async function askToSaveVersion(page: Page, name: string): Promise<Locator> {
  await page.keyboard.press("ControlOrMeta+Alt+s");
  const naming = page.getByRole("dialog", { name: "Save Version" });
  await naming.getByLabel("Version name").fill(name);
  await naming.getByRole("button", { name: "Save Version" }).click();
  return naming;
}

/** Saves a version of the site named `name`, by its shortcut. */
export async function saveVersion(page: Page, name: string): Promise<void> {
  const naming = await askToSaveVersion(page, name);
  // Once Windows CI kept it in the page past 5 s (#1463): this says what kept it, if it does again.
  await expectGone(naming, "The Save Version dialog");
}

/** The open site's file name, or none on the start screen. */
export const currentFile = (page: Page) =>
  page.evaluate(
    async () =>
      (await (window as unknown as RendererWindow).webforge.project.getCurrent())?.fileName,
  );

/** Asks `app`'s window to close, as its close button does: the system's box may ask first. */
export const askToClose = (app: WebforgeApp) =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

/**
 * Closes `app`'s window as the person does (the title bar's close button), which saves the site and
 * lists it in Recent, and waits until it has closed.
 */
export async function closeWindow(app: WebforgeApp): Promise<void> {
  // Once it has closed, not once Electron has torn its process down, which can take a minute (#534).
  const closed = app.untilClosed();
  await askToClose(app);
  await closed;
}

/** Adds a second page, Terms, with nothing on it, for links and the menu to go to. */
export function addTerms(site: SiteDoc): PageId {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const terms = "terms" as PageId;
  site.pages[terms] = {
    ...structuredClone(home),
    id: terms,
    slug: "terms",
    title: "Terms",
    doc: { root: { props: {} }, content: [] },
  };
  site.pageOrder.splice(1, 0, terms);
  return terms;
}
