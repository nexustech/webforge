import { COLOR_ROLES, type Oklch, type SiteDoc, THEME_ANIMATIONS } from "@webforge/model";
import { CURATED_THEMES, MOST_CONTRAST_PAIRS, themeContrast } from "@webforge/themes";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, home, type Setup, setup } from "./api.test-helper.js";

const PALE: Oklch = { l: 0.85, c: 0.12, h: 150 };
const SKY = { id: "csky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };

/** A site on a curated theme, where every pair of colours reads. */
const READS = CURATED_THEMES[0];
const onReads = (edit?: (doc: SiteDoc) => void): Setup =>
  setup(true, (doc) => {
    if (READS === undefined) throw new Error("no curated theme");
    doc.theme = structuredClone(READS);
    edit?.(doc);
  });

const theme = (s: Setup) => s.history.document.getState().theme;
const steps = (s: Setup) => s.history.state.getState().entries.length;

describe("a theme change's contrast (AS-6, #2110)", () => {
  it("answers with what it leaves hard to read, and a fix that, sent back, reads", async () => {
    const s = onReads();
    const api = createCommandApi(s.host);
    const before = theme(s);
    const pale = await api.run("setThemeTokens", { tokens: { colors: { primary: PALE } } }, app);
    if (pale.status !== "done") throw new Error(pale.message);
    expect(pale.contrast).toEqual(themeContrast(before, theme(s)));
    expect(pale.contrast?.pairs.every((pair) => pair.new && pair.fix === "colors.primary")).toBe(
      true,
    );

    const fix = pale.contrast?.fixes["colors.primary"];
    if (fix === undefined) throw new Error("no fix");
    const fixed = await api.run("setThemeTokens", { tokens: fix.tokens }, app);
    expect(fixed).toMatchObject({ status: "done" });
    expect(fixed).not.toHaveProperty("contrast");
  });

  it("leaves every other command's answer as it was", async () => {
    const s = onReads((doc) => {
      doc.theme.colors.primary = PALE;
    });
    const api = createCommandApi(s.host);
    const added = await api.run("addPage", { title: "Menu" }, app);
    expect(added.status).toBe("done");
    expect(added).not.toHaveProperty("contrast");
  });

  it("answers a plan with the contrast of the theme the whole plan leaves", async () => {
    const s = onReads();
    const api = createCommandApi(s.host);
    const before = theme(s);
    const result = await api.run(
      "plan",
      {
        title: "A greener look",
        commands: [
          { name: "setThemeTokens", input: { tokens: { colors: { primary: PALE } } } },
          { name: "addPage", input: { title: "Menu" } },
          { name: "setThemeTokens", input: { tokens: { colors: { accent: PALE } } } },
        ],
      },
      app,
    );
    if (result.status !== "done") throw new Error(result.message);
    expect(result.contrast).toEqual(themeContrast(before, theme(s)));
    expect(result.contrast?.pairs.some((pair) => pair.foreground === "accent")).toBe(true);
  });
});

describe("checkThemeTokens (AS-6, #2110)", () => {
  it("says what a change would set and leave hard to read, and changes nothing", () => {
    const s = onReads();
    const api = createCommandApi(s.host);
    const site = s.history.document.getState();
    const checked = api.query("checkThemeTokens", {
      tokens: { colors: { primary: PALE }, animations: "lively" },
    });
    if (checked.status !== "done") throw new Error(checked.message);
    expect(checked.data).toMatchObject({
      changes: [
        { path: "colors.primary", now: READS?.colors.primary, after: PALE },
        { path: "animations", now: READS?.animations ?? null, after: "lively" },
      ],
      contrast: {
        pairs: expect.arrayContaining([expect.objectContaining({ fix: "colors.primary" })]),
      },
    });
    // A query: no question, no step, the site as it was.
    expect(s.history.document.getState()).toBe(site);
    expect(steps(s)).toBe(0);
    expect(s.confirm).not.toHaveBeenCalled();
  });

  it("refuses as setThemeTokens would, in its words", async () => {
    const s = onReads();
    const api = createCommandApi(s.host);
    // Sky, one of the person's colours, in use: dropping it is refused (#1308).
    await api.run("setThemeTokens", { tokens: { ownColors: [SKY] } }, app);
    const location = home(s.history);
    const used = { location, nodeId: "heading", values: { lookColor: "own-csky" } };
    expect((await api.run("updateFields", used, app)).status).toBe("done");
    for (const tokens of [{ ownColors: [] }, { spacing: "enormous" }]) {
      const checked = api.query("checkThemeTokens", { tokens });
      const run = await api.run("setThemeTokens", { tokens }, app);
      expect(checked.status).not.toBe("done");
      expect(checked).toEqual(run);
    }
  });

  it(`lists at most ${MOST_CONTRAST_PAIRS} pairs, and says there are more`, () => {
    const s = onReads();
    const grey = Object.fromEntries(COLOR_ROLES.map((role) => [role, { l: 0.6, c: 0, h: 0 }]));
    const checked = createCommandApi(s.host).query("checkThemeTokens", {
      tokens: { colors: grey, inverse: grey },
    });
    if (checked.status !== "done") throw new Error(checked.message);
    const { contrast } = checked.data as { contrast: { pairs: unknown[]; more?: true } };
    expect(contrast.pairs).toHaveLength(MOST_CONTRAST_PAIRS);
    expect(contrast.more).toBe(true);
  });

  const color = fc.record({
    l: fc.double({ min: 0, max: 1, noNaN: true }),
    c: fc.double({ min: 0, max: 0.3, noNaN: true }),
    h: fc.double({ min: 0, max: 359, noNaN: true }),
  });
  const change = fc.record(
    {
      colors: fc.dictionary(fc.constantFrom(...COLOR_ROLES), color, { maxKeys: 4 }),
      animations: fc.constantFrom(...THEME_ANIMATIONS),
    },
    { requiredKeys: [] },
  );

  it("checks exactly what setThemeTokens then answers, for any change of tokens", async () => {
    await fc.assert(
      fc.asyncProperty(change, async (tokens) => {
        const s = onReads();
        const api = createCommandApi(s.host);
        const checked = api.query("checkThemeTokens", { tokens });
        const run = await api.run("setThemeTokens", { tokens }, app);
        if (checked.status !== "done" || run.status !== "done") {
          expect(checked).toEqual(run);
          return;
        }
        const { contrast } = checked.data as { contrast?: unknown };
        expect(contrast).toEqual(run.contrast);
      }),
      { numRuns: 40 },
    );
  });
});
