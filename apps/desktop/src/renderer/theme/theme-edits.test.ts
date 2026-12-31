import { DEFAULT_THEME, type SiteDoc, themeIdSchema } from "@webforge/model";
import {
  contrastRatio,
  FONT_PAIRINGS,
  THEME_PRESETS,
  textScaleOf,
  themePreset,
} from "@webforge/themes";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { Announcement } from "../editor/editor-session.js";
import { followThemeChange, type ThemeChange, themePreviewOf } from "../editor/theme-preview.js";
import { siteWideForTest, skippedNoticesForTest } from "../testing/fixtures.js";
import {
  answering,
  BRAND,
  RED,
  setUp,
  toastsOf,
  whileSaving,
} from "../testing/theme-edits.test-helper.js";
import { type ThemeAsksForTest, themeAsksForTest } from "../testing/theme-fixtures.js";
import { TOKEN_CONTROLS } from "./theme-controls.js";
import {
  lookReach,
  ownCopyName,
  setBrandColours,
  setFont,
  setLook,
  setPairing,
  setPaletteColor,
  setTextScale,
  setTextStep,
  setToken,
  switchPreset,
  withPaletteColor,
} from "./theme-edits.js";

const control = (key: string) => {
  const found = TOKEN_CONTROLS.find((each) => each.id === key);
  if (found === undefined) throw new Error(`no token ${key}`);
  return found;
};

describe("the Theme tab's edits (2.3a)", () => {
  it("runs Version History's hook before a change that asks nothing, and not before one it asks about (4.6)", async () => {
    const { session, theme } = setUp();
    const order: string[] = [];
    const siteWide = {
      ...siteWideForTest(),
      confirmSiteWide: vi.fn(async () => {
        order.push("asked");
        return true;
      }),
      beforeUnaskedChange: vi.fn(async () => {
        // The version holds the site before the change.
        order.push(`before, ${String(theme().cards.style)}`);
      }),
    };

    await setToken(session, { ...themeAsksForTest(), siteWide }, control("cards.style"), "raised");
    await setTextStep(session, { ...themeAsksForTest(), siteWide }, "h1", { size: "6xl" });
    // Another theme is asked about: the confirmed action's own hook runs instead.
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");
    await switchPreset(session, { ...themeAsksForTest(), siteWide }, bistro);

    expect(siteWide.beforeUnaskedChange).toHaveBeenCalledWith({
      action: "Changed card style",
      confirm: "Changed card style",
      destructive: false,
      affectedPages: Object.keys(session.history.document.getState().pages).length,
    });
    expect(order).toEqual(["before, flat", "before, raised", "asked"]);
    expect(siteWide.beforeUnaskedChange).toHaveBeenCalledTimes(2);
  });

  it("keeps both of two changes made while a version is saved, each writing only its own part", async () => {
    const { session, theme } = setUp();

    await whileSaving(
      (asks) => setTextStep(session, asks, "h1", { weight: 300 }),
      (asks) => setTextStep(session, asks, "h1", { leading: "relaxed" }),
      (asks) => setTextStep(session, asks, "h1", { size: "6xl" }),
    );
    expect(theme().typeScale.h1).toEqual({ size: "6xl", weight: 300, leading: "relaxed" });

    const lora = { family: "Lora", fallback: "serif" } as const;
    const pacifico = { family: "Pacifico", fallback: "sans-serif" } as const;
    await whileSaving(
      (asks) => setFont(session, asks, "accent", pacifico),
      (asks) => setFont(session, asks, "body", lora),
      // The accent, picked by now, no longer goes with the headings.
      (asks) => setFont(session, asks, "heading", lora),
    );
    expect(theme().fonts).toEqual({ heading: lora, body: lora, accent: pacifico });
  });

  it("keeps a colour chosen twice while a version is saved on the canvas, until its CSS is", async () => {
    const { session, theme } = setUp();
    const preview = {
      theme: { ...theme(), colors: { ...theme().colors, primary: RED } },
      chosen: true,
    };
    themePreviewOf(session).setState({ preview });
    const choose = (asks: ThemeAsksForTest) =>
      followThemeChange(session, setPaletteColor(session, asks, "colors", "primary", RED));

    expect(await whileSaving(choose, choose)).toEqual(["changed", "already"]);
    expect(themePreviewOf(session).getState().preview).toEqual(preview);
  });

  it("makes one step of the same choice made twice while a version is saved, and says it once", async () => {
    const { session, labels, theme } = setUp();
    const said = toastsOf(session);
    const lora = { family: "Lora", fallback: "serif" } as const;
    const twice = async (change: (asks: ThemeAsksForTest) => Promise<ThemeChange>) =>
      expect(await whileSaving(change, change)).toEqual(["changed", "already"]);

    await twice((asks) => setFont(session, asks, "heading", lora));
    await twice((asks) => setPaletteColor(session, asks, "colors", "primary", RED));
    await twice((asks) => setPaletteColor(session, asks, "inverse", "neutral", BRAND));
    await twice((asks) => setTextStep(session, asks, "h1", { weight: 300 }));
    expect(labels()).toEqual([
      "Changed fonts",
      "Changed brand colour",
      "Changed Neutral colour in reversed sections",
      "Changed text style for Heading 1",
    ]);
    expect(said).toHaveLength(3);
    // Each step undoes something.
    session.history.undo();
    expect(theme().typeScale.h1.weight).toBe(700);
  });

  it("sets a token as one step named for its group, and none for the value it has", async () => {
    const { session, labels, theme } = setUp();
    const notices: Announcement[] = [];
    session.onEntryAdded((_entry, _kind, announced) => notices.push(announced));

    await setToken(session, themeAsksForTest(), control("cards.style"), "raised");
    await setToken(session, themeAsksForTest(), control("headings.case"), "uppercase");
    await setToken(session, themeAsksForTest(), control("headings.case"), "uppercase");
    await setToken(session, themeAsksForTest(), control("effects.depth"), false);

    expect(theme().cards.style).toBe("raised");
    expect(theme().headings.case).toBe("uppercase");
    expect(theme().effects.depth).toBe(false);
    expect(labels()).toEqual(["Changed card style", "Changed heading style", "Changed effects"]);
    // Said after, with Undo, in one notice for each group (M1).
    const pages = Object.keys(session.history.document.getState().pages).length;
    const on = pages === 1 ? "on 1 page" : `on ${pages} pages`;
    expect(notices).toEqual([
      { message: `Changed card style ${on}`, id: "theme-token:cards" },
      { message: `Changed heading style ${on}`, id: "theme-token:headings" },
      { message: `Changed effects ${on}`, id: "theme-token:effects" },
    ]);
  });

  it("sets a text style's size as one step naming it", async () => {
    const { session, labels, theme } = setUp();

    await setTextStep(session, themeAsksForTest(), "h1", { size: "6xl" });

    expect(theme().typeScale.h1.size).toBe("6xl");
    expect(labels()).toEqual(["Changed text size for Heading 1"]);
  });

  it("sets every text style a size smaller or larger than its preset's as one step (LF-16)", async () => {
    const { session, labels, theme } = setUp();
    expect(textScaleOf(theme())).toBe("standard");

    expect(await setTextScale(session, themeAsksForTest(), "smaller")).toBe("changed");
    expect(theme().typeScale.h1.size).toBe("4xl");
    expect(theme().typeScale.body.size).toBe("base");
    expect(textScaleOf(theme())).toBe("smaller");
    // Already that size: no step.
    expect(await setTextScale(session, themeAsksForTest(), "smaller")).toBe("already");
    await setTextScale(session, themeAsksForTest(), "standard");

    expect(theme().typeScale).toEqual(DEFAULT_THEME.typeScale);
    expect(labels()).toEqual(["Changed text size", "Changed text size"]);
  });

  it("switches the preset once asked, with every page counted, as one step (D7)", async () => {
    const { session, labels, theme } = setUp();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");
    const pages = Object.keys(session.history.document.getState().pages).length;

    expect(await switchPreset(session, answering(false), bistro)).toBe(false);
    expect(labels()).toEqual([]);

    const confirm = answering(true);
    expect(await switchPreset(session, confirm, bistro)).toBe(true);
    expect(confirm.siteWide.asked).toContainEqual(
      expect.objectContaining({
        action: "Switch to the Theme “Bistro”?",
        confirm: "Switch Theme",
        destructive: false,
        affectedPages: pages,
      }),
    );
    expect(theme()).toEqual(bistro);
    expect(theme()).not.toBe(bistro);
    expect(labels()).toEqual(["Changed theme to “Bistro”"]);
  });

  it("switches at once with Ask before changes… off, saying so, and Undo brings it back (#2543)", async () => {
    const { session, theme } = setUp();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");
    const asks = answering(true);
    asks.siteWide.askFirst = false;
    const notices = skippedNoticesForTest(asks.siteWide, session);
    const before = session.history.document.getState();
    const pages = Object.keys(before.pages).length;

    expect(await switchPreset(session, asks, bistro)).toBe(true);

    expect(asks.siteWide.asked).toEqual([]);
    expect(theme()).toEqual(bistro);
    expect(notices).toEqual([
      `Changed theme to “Bistro” · ${pages === 1 ? "1 page of your site changed" : `${pages} pages of your site changed`}`,
    ]);
    session.history.undo();
    expect(session.history.document.getState()).toEqual(before);
  });

  it("keeps the person's own colours through a switch, adding those their own theme brings (TC-1a)", async () => {
    const sky = { id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    const moss = { id: "moss", name: "Moss", color: { l: 0.5, c: 0.1, h: 140 } };
    const site = starterSite();
    site.theme = { ...site.theme, ownColors: [sky] };
    const { session, theme } = setUp(site);
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    // A built-in theme has none of its own: the site's stay.
    await switchPreset(session, answering(true), bistro);
    expect(theme()).toEqual({ ...bistro, ownColors: [sky] });

    // One of the person's own themes brings its colours, first; one of the same id is the theme's.
    const mine = { ...bistro, ownColors: [moss, { ...sky, name: "Sky blue" }] };
    await switchPreset(session, answering(true), mine);
    expect(theme().ownColors).toEqual([moss, { ...sky, name: "Sky blue" }]);
  });

  it("keeps the site's Animations when switching theme, and brings none of its own (5.44, MO-1)", async () => {
    const site = starterSite();
    site.theme = { ...site.theme, animations: "lively" };
    const { session, theme } = setUp(site);
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    await switchPreset(session, answering(true), { ...bistro, animations: "off" });
    expect(theme()).toEqual({ ...bistro, animations: "lively" });

    // A site that never set them doesn't get the theme's: switching never turns movement on.
    const still = setUp(starterSite());
    await switchPreset(still.session, answering(true), { ...bistro, animations: "subtle" });
    expect(still.theme().animations).toBeUndefined();
  });

  it("changes a brand colour in reversed sections too, at their lightness (#200)", async () => {
    const { session, labels, theme } = setUp();
    const before = theme();
    const reversed = before.inverse?.primary;

    expect(await setPaletteColor(session, answering(true), "colors", "primary", BRAND)).toBe(
      "changed",
    );

    expect(theme().colors.primary).toEqual(BRAND);
    expect(theme().inverse?.primary).toEqual({ l: reversed?.l, c: BRAND.c, h: BRAND.h });
    expect(theme().inverse?.secondary).toEqual(before.inverse?.secondary);
    expect(labels()).toEqual(["Changed brand colour"]);
  });

  it("leaves reversed sections as they are for Surface and Text, and themes without them", async () => {
    const { session, theme } = setUp();
    const reversed = theme().inverse;

    await setPaletteColor(session, answering(true), "colors", "base-100", {
      l: 0.97,
      c: 0.01,
      h: 90,
    });
    await setPaletteColor(session, answering(true), "colors", "base-content", {
      l: 0.2,
      c: 0.01,
      h: 90,
    });
    expect(theme().inverse).toEqual(reversed);

    const site = starterSite();
    delete site.theme.inverse;
    const plain = setUp(site);
    await setPaletteColor(plain.session, answering(true), "colors", "secondary", BRAND);
    expect(plain.theme().inverse).toBeUndefined();
    expect(plain.labels()).toEqual(["Changed accent colour"]);
  });

  it("changes nothing for a colour it already has", async () => {
    const { session, labels, theme } = setUp();

    expect(
      await setPaletteColor(session, themeAsksForTest(), "colors", "accent", theme().colors.accent),
    ).toBe("already");
    expect(labels()).toEqual([]);
  });

  it("sets the fonts one at a time or as a pairing, as one step each", async () => {
    const { session, labels, theme } = setUp();
    const classic = FONT_PAIRINGS.find((pairing) => pairing.id === "classic");
    if (classic === undefined) throw new Error("no Classic pairing");

    await setFont(session, answering(true), "heading", { family: "Lora", fallback: "serif" });
    expect(theme().fonts.heading).toEqual({ family: "Lora", fallback: "serif" });
    expect(theme().fonts.body.family).toBe("Inter");

    await setPairing(session, answering(true), classic);
    expect(theme().fonts.heading.family).toBe("Playfair Display");
    expect(theme().fonts.body.family).toBe("Source Sans 3");
    expect(await setPairing(session, answering(true), classic)).toBe("already");

    // The accent font (3.22) is set on its own, and a pairing keeps it.
    const said = toastsOf(session);
    await setFont(session, themeAsksForTest(), "accent", {
      family: "Pacifico",
      fallback: "sans-serif",
    });
    // Its toast says only the accent changed.
    expect(said).toEqual([expect.stringMatching(/^Accent font changed on \d+ pages?$/)]);
    expect(theme().fonts.accent).toEqual({ family: "Pacifico", fallback: "sans-serif" });
    expect(theme().fonts.heading.family).toBe("Playfair Display");
    const simple = FONT_PAIRINGS.find((pairing) => pairing.id === "simple");
    if (simple === undefined) throw new Error("no Simple pairing");
    await setPairing(session, answering(true), simple);
    expect(theme().fonts.accent.family).toBe("Pacifico");

    expect(labels()).toEqual(["Changed fonts", "Changed fonts", "Changed fonts", "Changed fonts"]);
  });

  it("moves an accent that is still the headings' font with them, and keeps one picked on its own (#644)", async () => {
    const { session, labels, theme } = setUp();
    const pairing = (id: string) => {
      const found = FONT_PAIRINGS.find((each) => each.id === id);
      if (found === undefined) throw new Error(`no ${id} pairing`);
      return found;
    };
    // The starter site's accent is a copy of its heading font, as format 11 and the themes give it.
    expect(theme().fonts.accent).toEqual(theme().fonts.heading);

    // A pairing, then a heading font: the accent goes with the headings each time, in their step.
    await setPairing(session, answering(true), pairing("classic"));
    expect(theme().fonts.accent).toEqual(theme().fonts.heading);
    await setFont(session, answering(true), "heading", { family: "Lora", fallback: "serif" });
    expect(theme().fonts.accent).toEqual({ family: "Lora", fallback: "serif" });
    expect(labels()).toEqual(["Changed fonts", "Changed fonts"]);
    session.history.undo();
    expect(theme().fonts.accent).toEqual(theme().fonts.heading);
    expect(theme().fonts.heading.family).toBe("Playfair Display");

    // Picked on its own, it stays through a heading font and a pairing.
    await setFont(session, answering(true), "accent", {
      family: "Pacifico",
      fallback: "sans-serif",
    });
    await setFont(session, answering(true), "heading", { family: "Lora", fallback: "serif" });
    await setPairing(session, answering(true), pairing("simple"));
    expect(theme().fonts.accent).toEqual({ family: "Pacifico", fallback: "sans-serif" });
    // The body text's font never moves it either.
    await setFont(session, answering(true), "body", { family: "Lora", fallback: "serif" });
    expect(theme().fonts.accent.family).toBe("Pacifico");
  });

  it("sets a text style's size, weight and line height as one step naming it", async () => {
    const { session, labels, theme } = setUp();

    await setTextStep(session, themeAsksForTest(), "h2", { weight: 800, leading: "normal" });
    await setTextStep(session, themeAsksForTest(), "h2", { weight: 800 });

    expect(theme().typeScale.h2).toEqual({ size: "3xl", weight: 800, leading: "normal" });
    expect(labels()).toEqual(["Changed text style for Heading 2"]);
  });

  it("sets the page's colours by the one rule, and reversed sections' on their own (F-DS-7)", async () => {
    const { session, labels, theme } = setUp();
    const reversed = theme().inverse?.primary;
    const page = theme().colors["info-content"];

    // A page brand colour in Theme Studio, as in the Theme tab: reversed sections take its hue.
    await setPaletteColor(session, answering(true), "colors", "primary", BRAND);
    expect(theme().inverse?.primary).toEqual({ l: reversed?.l, c: BRAND.c, h: BRAND.h });
    await setPaletteColor(session, answering(true), "inverse", "info-content", BRAND);
    expect(theme().inverse?.["info-content"]).toEqual(BRAND);
    expect(theme().colors["info-content"]).toEqual(page);

    expect(labels()).toEqual([
      "Changed brand colour",
      "Changed Text on Information colour in reversed sections",
    ]);
  });

  it("gives a theme without reversed colours its own, from those it showed, once one changes", async () => {
    const site = starterSite();
    delete site.theme.inverse;
    const { session, theme } = setUp(site);
    const shown = theme().colors.neutral;

    await setPaletteColor(session, themeAsksForTest(), "inverse", "primary", BRAND);

    expect(theme().inverse?.primary).toEqual(BRAND);
    // Its surface was the neutral colour, as such a theme shows reversed sections.
    expect(theme().inverse?.["base-100"]).toEqual(shown);
    session.history.undo();
    expect(theme().inverse).toBeUndefined();
  });

  it("uses colours from an image at once, as one step, reversed sections following (PG-2)", async () => {
    const { session, labels, theme } = setUp();
    const before = theme();
    const proposal = {
      primary: BRAND,
      "primary-content": { l: 0.98, c: 0.02, h: 30 },
      secondary: { l: 0.45, c: 0.15, h: 250 },
      "secondary-content": { l: 0.98, c: 0.02, h: 250 },
      accent: { l: 0.5, c: 0.12, h: 150 },
      "accent-content": { l: 0.98, c: 0.02, h: 150 },
    };

    const said = toastsOf(session);
    const asks = answering(false);
    await setBrandColours(session, asks, proposal, "Logo.png");
    expect(asks.siteWide.asked).toEqual([]);
    expect(said).toEqual([expect.stringMatching(/^Colours from “Logo.png” used on \d+ pages?$/)]);

    expect(theme().colors.secondary).toEqual(proposal.secondary);
    expect(theme().colors["accent-content"]).toEqual(proposal["accent-content"]);
    // Reversed sections: the proposal's hues, fitted to their surface with their text (#462).
    const reversed = theme().inverse;
    const surface = reversed?.["base-100"] ?? BRAND;
    expect(reversed?.secondary.h).toBeCloseTo(proposal.secondary.h);
    expect(contrastRatio(reversed?.secondary ?? BRAND, surface)).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatio(reversed?.["secondary-content"] ?? BRAND, reversed?.secondary ?? BRAND),
    ).toBeGreaterThanOrEqual(4.5);
    expect(reversed?.["base-100"]).toEqual(before.inverse?.["base-100"]);
    expect(theme().colors["base-100"]).toEqual(before.colors["base-100"]);
    expect(labels()).toEqual(["Changed brand colours from “Logo.png”"]);

    // The same image again: they're in use, so the suggestion closes, with nothing to undo.
    await setBrandColours(session, asks, proposal, "Logo.png");
    expect(labels()).toHaveLength(1);
    expect(said).toHaveLength(1);
  });

  it("undoes them all back to the theme it started with", async () => {
    const { session, theme } = setUp();
    const start = theme();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    await switchPreset(session, themeAsksForTest(), bistro);
    await setPaletteColor(session, themeAsksForTest(), "colors", "primary", BRAND);
    await setToken(session, themeAsksForTest(), control("sections.rhythm"), "alternating");
    await setTextStep(session, themeAsksForTest(), "body", { size: "base" });
    while (session.history.undo()) {
      // Every step, back to the start.
    }

    expect(theme()).toEqual(start);
  });
});

/**
 * My themes for a theme saved without asking (LF-15), listing themes named `taken`; `list` is what
 * it lists, as `{ id, name }`, for a test to add to, rename or delete from.
 */
function naming(...taken: string[]) {
  const list: { id: string; name: string }[] = taken.map((name, index) => ({
    id: `listed${index}`,
    name,
  }));
  const names = {
    taken: () => list.map((each) => each.name),
    nameOf: (id: string) => list.find((each) => each.id === id)?.name,
    ready: async () => undefined,
  };
  return { ...themeAsksForTest({ names }), list };
}

describe("your own themes (2.23, PH2-17)", () => {
  it("saves the person's own version of a built-in theme at its first change, without asking (LF-15)", async () => {
    const { session, labels, theme } = setUp();
    const builtIn = JSON.stringify(THEME_PRESETS);
    const asks = naming("Bistro (yours)");

    expect(await setPaletteColor(session, asks, "colors", "primary", BRAND)).toBe("changed");

    expect(theme().colors.primary).toEqual(BRAND);
    expect(theme().own).toEqual({ id: expect.any(String), name: "Light (yours)" });
    expect(theme().preset).toBe("light");
    // One step, named for the change: the change and the new theme together. The built-in themes
    // are as they were.
    expect(labels()).toEqual(["Changed brand colour"]);
    expect(JSON.stringify(THEME_PRESETS)).toBe(builtIn);
    expect(DEFAULT_THEME.own).toBeUndefined();

    // The person's own theme changes as any change does, keeping its name.
    await setToken(session, asks, control("cards.style"), "raised");
    expect(theme().own?.name).toBe("Light (yours)");
    expect(labels()).toEqual(["Changed brand colour", "Changed card style"]);

    session.history.undo();
    session.history.undo();
    expect(theme().own).toBeUndefined();
    expect(theme().colors.primary).not.toEqual(BRAND);
  });

  it("leaves a built-in theme built in when the site's Animations change: they're the site's (5.46)", async () => {
    const { session, labels, theme } = setUp();
    const asks = naming();
    const animations = control("animations");

    // Off on a site that never set it: nothing to change, so no step.
    expect(await setToken(session, asks, animations, "off")).toBe("already");
    expect(session.history.entries()).toEqual([]);
    expect(await setToken(session, asks, animations, "subtle")).toBe("changed");

    expect(theme().animations).toBe("subtle");
    expect(theme().own).toBeUndefined();
    expect(labels()).toEqual(["Changed animations"]);
    // Off again is a step of its own, kept as "off".
    await setToken(session, asks, animations, "off");
    expect(theme().animations).toBe("off");
    session.history.undo();
    session.history.undo();
    expect(theme().animations).toBeUndefined();

    // A look's change then saves the person's own copy, which keeps the site's Animations.
    await setToken(session, asks, animations, "subtle");
    await setPaletteColor(session, asks, "colors", "primary", BRAND);
    expect(theme().own?.name).toBe("Light (yours)");
    expect(theme().animations).toBe("subtle");
    // On the person's own theme they're stored as any of its values, under the same label.
    await setToken(session, asks, animations, "lively");
    expect(theme().animations).toBe("lively");
    expect(labels().slice(-3)).toEqual([
      "Changed animations",
      "Changed brand colour",
      "Changed animations",
    ]);
    // Taking another theme keeps them (5.44).
    await switchPreset(session, themeAsksForTest(), themePreset("bistro") ?? DEFAULT_THEME);
    expect(theme().preset).toBe("bistro");
    expect(theme().animations).toBe("lively");
  });

  it("saves the same version again after an undo, so trying colours keeps one theme (LF-15)", async () => {
    const { session, theme } = setUp();
    // My themes as the window keeps them: each saved theme is listed from then on.
    const asks = naming();

    await setPaletteColor(session, asks, "colors", "primary", BRAND);
    const first = theme().own;
    if (first !== undefined) asks.list.push({ ...first });
    session.history.undo();
    expect(theme().own).toBeUndefined();
    await setPaletteColor(session, asks, "colors", "primary", { l: 0.6, c: 0.1, h: 200 });

    // The same id and name, which My themes keeps in place: not "Light (yours, 2)".
    expect(theme().own).toEqual(first);
    expect(first?.name).toBe("Light (yours)");
    // Another opening of a site saves one of its own.
    const other = setUp();
    await setPaletteColor(other.session, asks, "colors", "primary", BRAND);
    expect(other.theme().own?.id).not.toBe(first?.id);
    expect(other.theme().own?.name).toBe("Light (yours, 2)");
  });

  it("saves a new version once the person deletes theirs, and keeps a name they gave it (LF-15)", async () => {
    const { session, theme } = setUp();
    const asks = naming();
    const tryColour = async (h: number) => {
      await setPaletteColor(session, asks, "colors", "primary", { l: 0.5, c: 0.2, h });
      const own = theme().own;
      if (own !== undefined && asks.list.every((each) => each.id !== own.id)) {
        asks.list.push({ ...own });
      }
      return own;
    };

    // Renamed in My themes meanwhile: the same one, by their name.
    const first = await tryColour(30);
    session.history.undo();
    const listed = asks.list.find((each) => each.id === first?.id);
    if (listed !== undefined) listed.name = "Cafe colours";
    expect(await tryColour(60)).toEqual({ id: first?.id, name: "Cafe colours" });

    // Deleted from My themes meanwhile: a new one, which My themes can list.
    session.history.undo();
    asks.list.splice(0);
    const fresh = await tryColour(90);
    expect(fresh?.id).not.toBe(first?.id);
    expect(fresh?.name).toBe("Light (yours)");
  });

  it("names the saved version after the theme, numbered when the person has that name (LF-15)", () => {
    expect(ownCopyName("Bistro", [])).toBe("Bistro (yours)");
    expect(ownCopyName("Bistro", ["Bistro (yours)", "Light (yours)"])).toBe("Bistro (yours, 2)");
    expect(ownCopyName("Bistro", ["Bistro (yours)", "Bistro (yours, 2)"])).toBe(
      "Bistro (yours, 3)",
    );
  });

  it("changes a colour or the fonts at once, its toast saying how far it reached (LF-15)", async () => {
    const { session, labels } = setUp();
    const said = toastsOf(session);
    const pages = Object.keys(session.history.document.getState().pages).length;
    const asks = answering(false);

    expect(await setPaletteColor(session, asks, "colors", "primary", BRAND)).toBe("changed");
    expect(await setFont(session, asks, "heading", { family: "Lora", fallback: "serif" })).toBe(
      "changed",
    );
    expect(
      await setFont(session, asks, "accent", { family: "Inter", fallback: "sans-serif" }),
    ).toBe("changed");
    expect(await setPaletteColor(session, asks, "inverse", "primary", BRAND)).toBe("changed");

    // Nothing asked, even with a question that would refuse.
    expect(asks.siteWide.asked).toEqual([]);
    expect(said).toEqual([
      `Brand colour changed on ${pages} pages`,
      `Fonts changed on ${pages} pages`,
      `Accent font changed on ${pages} pages`,
      `Brand colour changed in reversed sections on ${pages} pages`,
    ]);
    // One step each, named for what changed, which Undo reverses.
    expect(labels()).toEqual([
      "Changed brand colour",
      "Changed fonts",
      "Changed fonts",
      "Changed Brand colour in reversed sections",
    ]);
  });

  it("says “Not changed” when another theme's question is cancelled, and nothing when answered (#614)", async () => {
    const { session, labels } = setUp();
    const notify = vi.fn();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    // As an Escape answers it.
    expect(await switchPreset(session, { ...answering(false), notify }, bistro)).toBe(false);
    expect(notify).toHaveBeenLastCalledWith("Not changed");
    expect(labels()).toEqual([]);

    // Answered, it changes and says nothing.
    expect(await switchPreset(session, { ...answering(true), notify }, bistro)).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("switches to one of the person's own themes as one step named for it", async () => {
    const { session, labels, theme } = setUp();
    const mine = {
      ...DEFAULT_THEME,
      scheme: "dark" as const,
      own: { id: themeIdSchema.parse("theme0000000000c"), name: "Night" },
    };

    await switchPreset(session, naming(), mine);

    expect(theme()).toEqual(mine);
    expect(labels()).toEqual(["Changed theme to “Night”"]);
  });
});

describe("the theme's looks (3.12, CT-1)", () => {
  /** The starter site with three Buttons: two on the home page, one with corners of its own, and one in the Footer. */
  function withButtons(): SiteDoc {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content.push({
      type: "Section",
      props: {
        id: "band",
        content: [
          { type: "Button", props: { id: "plain", label: "Book" } },
          { type: "Button", props: { id: "own", label: "Call", lookCorners: "none" } },
        ],
      },
    });
    site.layout.footer.push({ type: "Button", props: { id: "foot", label: "Top" } });
    return site;
  }

  it("counts the elements of a kind that leave a field to its look, wherever they are", () => {
    const site = withButtons();

    expect(lookReach(site, "Button", ["lookCorners"])).toBe(2);
    expect(lookReach(site, "Button", ["lookCorners", "lookShadow"])).toBe(3);
    expect(lookReach(site, "Gallery", ["lookCorners"])).toBe(0);
  });

  it("sets a kind's look as one step, after asking how many it restyles (D7)", async () => {
    const { session, labels, theme } = setUp(withButtons());
    const asks = answering(true);

    expect(await setLook(session, asks, "Button", "Button", { lookCorners: "full" })).toBe(
      "changed",
    );

    expect(theme().looks).toEqual({ Button: { lookCorners: "full" } });
    expect(labels()).toEqual(["Changed the theme's look for Button"]);
    expect(asks.siteWide.asked).toContainEqual(
      expect.objectContaining({
        action: "Change How Every Button Looks?",
        description: "This restyles the 2 on the site that have no look of their own.",
      }),
    );
    session.history.undo();
    expect(theme().looks).toBeUndefined();
  });

  it("sets a kind's look at once with Ask before changes… off, and Undo brings it back (#2543)", async () => {
    const { session, theme } = setUp(withButtons());
    const asks = answering(true);
    asks.siteWide.askFirst = false;
    const notices = skippedNoticesForTest(asks.siteWide, session);
    const before = session.history.document.getState();

    expect(await setLook(session, asks, "Button", "Button", { lookCorners: "full" })).toBe(
      "changed",
    );

    expect(asks.siteWide.asked).toEqual([]);
    expect(theme().looks).toEqual({ Button: { lookCorners: "full" } });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(
      /^Changed the theme's look for Button · \d+ pages? of your site changed$/,
    );
    session.history.undo();
    expect(session.history.document.getState()).toEqual(before);
  });

  it("changes nothing when the question is cancelled, or the look has the value", async () => {
    const { session, labels, theme } = setUp(withButtons());

    expect(
      await setLook(session, answering(false), "Button", "Button", { lookCorners: "full" }),
    ).toBe("declined");
    await setLook(session, themeAsksForTest(), "Button", "Button", { lookCorners: "full" });
    expect(
      await setLook(session, themeAsksForTest(), "Button", "Button", { lookCorners: "full" }),
    ).toBe("already");

    expect(theme().looks).toEqual({ Button: { lookCorners: "full" } });
    expect(labels()).toEqual(["Changed the theme's look for Button"]);
  });

  it("changes nothing, and asks nothing, for a value the look has with its devices in another order (A18)", async () => {
    const { session, labels } = setUp(withButtons());
    await setLook(session, themeAsksForTest(), "Button", "Button", {
      lookCorners: { $responsive: { desktop: "full", mobile: "none" } },
    });
    const asks = answering(true);

    expect(
      await setLook(session, asks, "Button", "Button", {
        lookCorners: { $responsive: { mobile: "none", desktop: "full" } },
      }),
    ).toBe("already");

    expect(asks.siteWide.asked).toEqual([]);
    expect(labels()).toEqual(["Changed the theme's look for Button"]);
  });

  it("takes a look off as a reset, leaving no empty look behind", async () => {
    const { session, labels, theme } = setUp(withButtons());
    await setLook(session, themeAsksForTest(), "Button", "Button", {
      lookCorners: "full",
      lookShadow: "large",
    });
    await setLook(session, themeAsksForTest(), "Heading", "Heading", { lookItalic: true });

    await setLook(session, themeAsksForTest(), "Button", "Button", {
      lookCorners: undefined,
      lookShadow: undefined,
    });
    expect(theme().looks).toEqual({ Heading: { lookItalic: true } });
    await setLook(session, themeAsksForTest(), "Heading", "Heading", { lookItalic: undefined });

    expect(theme().looks).toBeUndefined();
    expect(labels().slice(2)).toEqual([
      "Reset the theme's look for Button",
      "Reset the theme's look for Heading",
    ]);
  });
});

describe("a colour being chosen, as its change would make the theme (5.30)", () => {
  it("sets the page's colour as the change does, a brand colour's reversed one following, without touching the theme", () => {
    const theme = structuredClone(DEFAULT_THEME);
    theme.inverse = structuredClone(theme.colors);
    const next = withPaletteColor(theme, "colors", "primary", RED);
    expect(next.colors.primary).toEqual(RED);
    expect(next.inverse?.primary).toMatchObject({ c: RED.c, h: RED.h });
    expect(theme.colors.primary).toEqual(DEFAULT_THEME.colors.primary);
  });
});
