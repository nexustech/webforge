import type { WebforgeApp } from "./launch.js";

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
