import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_FEATURE_ORDER } from "./app-features.js";

/**
 * The features' order as it was when the list left `app.ts` (#2365). Each site event goes to the
 * features in this order, synchronously: the backups first, as a site opens, then the rest. A
 * change to it changes when each feature acts, so it's made here on purpose, never by a move.
 *
 * The first five came in with #2003, told of no site. The preferences and the window's two calls
 * keep the place `startApp` registered them in, which nothing depends on. The two clipboards' work
 * before the site closes must run before AI apps' server stops (`closing`), as it did in
 * `handleQuitting`.
 */
const PINNED = [
  "preferences",
  "sitePicture",
  "flushOnClose",
  "elementClipboard",
  "secretClipboard",
  "backups",
  "recentSites",
  "myThemes",
  "fonts",
  "templates",
  "export",
  "preview",
  "codeTrust",
  "destinations",
  "publish",
  "media",
  "canvasStyles",
  "updates",
  "versions",
  "aiApps",
  "assistant",
  "appCalls",
  "siteCalls",
  "publishCalls",
  "netlify",
  "usage",
] as const;

describe("the app's features (#2365)", () => {
  it("keeps the order sites' events reach them in, first; a feature added goes after them", () => {
    expect(APP_FEATURE_ORDER.slice(0, PINNED.length)).toEqual(PINNED);
  });

  it("lists each feature once", () => {
    expect(new Set(APP_FEATURE_ORDER).size).toBe(APP_FEATURE_ORDER.length);
  });

  it("stays under 400 lines, as app.ts does: it grows with each domain", () => {
    const source = readFileSync(new URL("./app-features.ts", import.meta.url), "utf8");

    expect(source.split("\n").length).toBeLessThan(400);
  });
});
