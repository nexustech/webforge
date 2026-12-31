import { expect, test } from "@playwright/test";
import { checkWithAxe } from "./axe.js";

// The stories' quicker way to run axe can't look inside a frame of another origin, so a page with a
// frame is checked the longer way (#3084). Were it not, a fault in one would pass unseen.

const FAULT = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
const page = (body: string) =>
  `<!doctype html><html lang="en"><title>Test</title><body>${body}</body></html>`;

/** The rules axe found broken, and where. */
const found = ({ violations }: Awaited<ReturnType<typeof checkWithAxe>>) =>
  violations.map((violation) => [violation.id, violation.nodes.map((node) => node.target)]);

test("axe finds a fault in the page itself", async ({ page: window }) => {
  await window.setContent(page(FAULT));
  expect(window.frames()).toHaveLength(1);
  expect(found(await checkWithAxe(window))).toEqual([["image-alt", [["img"]]]]);
});

test("axe finds a fault inside a sandboxed frame, whose origin isn't the page's", async ({
  page: window,
}) => {
  const inside = page(FAULT).replaceAll('"', "&quot;");
  await window.setContent(
    page(`<iframe title="Site" sandbox="allow-scripts" srcdoc="${inside}"></iframe>`),
  );
  await window.frameLocator("iframe").locator("img").waitFor({ state: "attached" });
  expect(found(await checkWithAxe(window))).toEqual([["image-alt", [["iframe", "img"]]]]);
});
