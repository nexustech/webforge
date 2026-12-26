import { randomUUID } from "node:crypto";
import { expect, test } from "./test.js";

// What main loads at its first use rather than as it starts (#2884), in the built app: that it's
// there to load, and what the wait costs. `main-start.spec.ts` holds that it isn't loaded before.

/** The renderer's `window.webforge`, as far as this call goes. */
type NetlifyWindow = {
  readonly webforge: {
    readonly project: { getCurrent(): Promise<{ sessionId: string } | null> };
    readonly netlify: { sites(sessionId: string, account: object): Promise<unknown> };
  };
};

test("Netlify's calls load at the first one, and answer", async ({ page }, info) => {
  /** Netlify's sites for a sign-in never made: refused in main, with no request to anyone. */
  const ask = () =>
    page.evaluate(async (handle) => {
      const { project, netlify } = (window as unknown as NetlifyWindow).webforge;
      const sessionId = (await project.getCurrent())?.sessionId ?? "";
      const began = performance.now();
      const answer = await netlify.sites(sessionId, { handle });
      return { answer, took: performance.now() - began };
    }, randomUUID());

  const first = await ask();
  const second = await ask();
  const signedOut = { status: "failed", reason: "signed-out" };
  expect([first.answer, second.answer]).toEqual([signedOut, signedOut]);
  const description = `${first.took.toFixed(1)} ms, then ${second.took.toFixed(1)} ms once loaded`;
  info.annotations.push({ type: "Netlify's first call", description });
  console.log(`Netlify's first call: ${description}`);
});
