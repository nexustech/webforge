import { expect, type Page } from "@playwright/test";
import type { WebforgeApp } from "./launch.js";
import { readSite } from "./sites.js";

/**
 * Sends `request` to the open site's window as an AI app's request, through main's bridge as the
 * MCP server does (`exposeForE2eTests`, only in an app that isn't packaged), and resolves with the
 * window's answer. A command that asks the person waits for their answer.
 */
export const askAiBridge = (app: WebforgeApp, request: object) =>
  app.evaluate(async (_electron, sent) => {
    type Bridge = { ask(request: unknown): Promise<unknown> };
    return (globalThis as unknown as { webforgeAi: Bridge }).webforgeAi.ask(sent);
  }, request);

/** Has an AI app change the home page of the site open in `page` with the command `name`. */
export async function changeHomePage(
  app: WebforgeApp,
  page: Page,
  name: "editText" | "updateFields",
  input: object,
): Promise<void> {
  const pageId = (await readSite(page))?.homePageId;
  const answer = await askAiBridge(app, {
    kind: "command",
    name,
    app: "Claude",
    input: { location: { kind: "page", pageId }, ...input },
  });
  expect(answer).toMatchObject({ status: "done" });
}
