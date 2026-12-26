import { randomUUID } from "node:crypto";
import type { TestInfo } from "@playwright/test";
import { expect, test } from "./test.js";

// What main loads at its first use rather than as it starts (#2884), in the built app: that it's
// there to load, and what the wait costs. `main-start.spec.ts` holds that it isn't loaded before.

/** The renderer's `window.webforge`, as far as these calls go. */
type FirstUseWindow = {
  readonly webforge: {
    readonly project: { getCurrent(): Promise<{ sessionId: string } | null> };
    readonly assistant: { status(): Promise<unknown> };
    readonly netlify: { sites(sessionId: string, account: object): Promise<unknown> };
  };
};

/** Puts how long `what`'s first and second calls took in the report and the run's log. */
function note(info: TestInfo, what: string, first: number, second: number): void {
  const description = `${first.toFixed(1)} ms, then ${second.toFixed(1)} ms once loaded`;
  info.annotations.push({ type: what, description });
  console.log(`${what}: ${description}`);
}

test("Netlify's calls load at the first one, and answer", async ({ page }, info) => {
  /** Netlify's sites for a sign-in never made: refused in main, with no request to anyone. */
  const ask = () =>
    page.evaluate(async (handle) => {
      const { project, netlify } = (window as unknown as FirstUseWindow).webforge;
      const sessionId = (await project.getCurrent())?.sessionId ?? "";
      const began = performance.now();
      const answer = await netlify.sites(sessionId, { handle });
      return { answer, took: performance.now() - began };
    }, randomUUID());

  const first = await ask();
  const second = await ask();
  const signedOut = { status: "failed", reason: "signed-out" };
  expect([first.answer, second.answer]).toEqual([signedOut, signedOut]);
  note(info, "Netlify's first call", first.took, second.took);
});

test.describe("on the start screen", () => {
  // With a site open, the editor has asked for the assistant's status already.
  test.use({ launch: { site: false } });

  test("the assistant loads at its first call, and answers", async ({ page }, info) => {
    const ask = () =>
      page.evaluate(async () => {
        const { assistant } = (window as unknown as FirstUseWindow).webforge;
        const began = performance.now();
        const answer = await assistant.status();
        return { answer, took: performance.now() - began };
      });

    const first = await ask();
    const second = await ask();
    expect(first.answer).toMatchObject({ enabled: false });
    expect(second.answer).toEqual(first.answer);
    note(info, "The assistant's first call", first.took, second.took);
  });
});
