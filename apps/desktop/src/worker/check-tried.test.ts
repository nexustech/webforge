import type { DrawingsCheck } from "@webforge/pipeline";
import { shortLimit } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { checkTried } from "./check-tried.js";

const STYLES = {} as Parameters<DrawingsCheck>[2];
const job = (...htmls: string[]) => ({
  type: "check-tried" as const,
  source: 'const a = "odd";',
  fields: {},
  defaults: {},
  draws: htmls.map((html) => ({ html, props: {} })),
});

// What it says of each mistake, by the real rules, is `component-check.test.ts`'s.
describe("the read of what a component drew (C8, #2166)", () => {
  it("names a class only its CSS gives away, and a fault only a browser's reading does", async () => {
    const gate: DrawingsCheck = async () => ({
      0: { html: '<p class="p-4">a</p>' },
      1: { problem: "code" },
    });
    const { problems } = await checkTried(
      job('<p class="p-4 odd">a</p>', "<p>b</p>"),
      gate,
      STYLES,
    );
    expect(problems).toEqual([{ code: "moves" }, { code: "class-page", name: "odd", line: 1 }]);
  });

  it("reads the longest there can be at once, whatever its tags are like", async () => {
    const same: DrawingsCheck = async (drawings) => drawings;
    const began = performance.now();
    // Each tag is looked for to the end, and none of them ends.
    await checkTried(job(`<div>${"<a".repeat(49_000)}'</div>`), same, STYLES);
    expect(performance.now() - began).toBeLessThan(
      shortLimit(5_000, "a speed check: it takes a fraction of a second"),
    );
  });

  it.each([
    ["a run of hyphens", `<p a${"-".repeat(60)}b="1">a</p>`, `// a${"-".repeat(99_000)}`],
    [
      "thousands of names",
      `<p ${Array.from({ length: 9_000 }, (_, n) => `a${n}="1"`).join(" ")}>a</p>`,
      "a ".repeat(49_000),
    ],
  ])("finds the lines of what's lost at once: %s", async (_, html, source) => {
    const same: DrawingsCheck = async (drawings) => drawings;
    const began = performance.now();
    const { problems } = await checkTried({ ...job(html, html), source }, same, STYLES);
    expect(performance.now() - began).toBeLessThan(
      shortLimit(8_000, "a speed check: it takes about a second"),
    );
    expect(problems[0]).toMatchObject({ code: "taken-out" });
  });

  it("names a class as the code has it, with what HTML writes another way", async () => {
    const gate: DrawingsCheck = async () => ({ 0: { html: "<p>a</p>" } });
    const { problems } = await checkTried(job('<p class="[&amp;_a]:p-4">a</p>'), gate, STYLES);
    expect(problems).toEqual([{ code: "class-page", name: "[&_a]:p-4" }]);
  });

  it("never has one that's too long read", async () => {
    const seen: string[][] = [];
    const gate: DrawingsCheck = async (drawings) => {
      seen.push(Object.keys(drawings));
      return drawings;
    };
    const { problems } = await checkTried(job("a".repeat(100_001), "<p>b</p>"), gate, STYLES);
    expect(seen).toEqual([["1"]]);
    expect(problems).toEqual([{ code: "drawing-too-long" }]);
  });
});
