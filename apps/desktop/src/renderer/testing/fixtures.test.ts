import { graphemes } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import {
  canvasPointerForTest,
  LONG_NAMES,
  preferencesForTest,
  registriesForTest,
  siteWideForTest,
} from "./fixtures.js";
import { themeAsksForTest } from "./theme-fixtures.js";

describe("LONG_NAMES (#1767)", () => {
  it.each(Object.entries(LONG_NAMES))("has a %s 60 characters long", (_, name) => {
    expect(graphemes(name)).toHaveLength(60);
  });
});

describe("siteWideForTest (#2011)", () => {
  const question = {
    action: "Delete Page?",
    confirm: "Delete",
    destructive: true,
    affectedPages: 2,
    skippable: false,
  };

  it("answers with agree, which a test can change between questions, and keeps what it asked", async () => {
    const siteWide = siteWideForTest({ agree: false });
    expect(await siteWide.confirmSiteWide(question)).toBe(false);
    siteWide.agree = true;
    expect(await siteWide.confirmSiteWide(question)).toBe(true);
    expect(siteWide.asked).toEqual([question, question]);
  });

  it("agrees unless told otherwise", async () => {
    expect(await siteWideForTest().confirmSiteWide(question)).toBe(true);
  });
});

describe("themeAsksForTest (#2011)", () => {
  it("names My themes, with none kept yet, and agrees unless told otherwise", () => {
    expect(themeAsksForTest().names.taken()).toEqual([]);
    expect(themeAsksForTest().siteWide.agree).toBe(true);
    expect(themeAsksForTest({ agree: false }).siteWide.agree).toBe(false);
  });
});

describe("canvasPointerForTest (#2011)", () => {
  it("records what it's told to show, in order", () => {
    const pointer = canvasPointerForTest();
    pointer.outline("a");
    pointer.markDrop(null);
    expect(pointer.calls).toEqual([
      ["outline", "a"],
      ["markDrop", null],
    ]);
  });
});

describe("preferencesForTest (#2011)", () => {
  it("starts from the defaults with what it's given over them, in Design mode unless told", () => {
    expect(preferencesForTest().getState()).toEqual({
      preferences: DEFAULT_PREFERENCES,
      mode: "design",
    });
    expect(
      preferencesForTest({ preferences: { theme: "dark" }, mode: "content" }).getState(),
    ).toEqual({ preferences: { ...DEFAULT_PREFERENCES, theme: "dark" }, mode: "content" });
  });

  it("keeps each change it saves, in order", () => {
    const preferences = preferencesForTest();

    preferences.change({ theme: "dark" });
    preferences.change({ editorLevel: "advanced" });

    expect(preferences.saved).toEqual([{ theme: "dark" }, { editorLevel: "advanced" }]);
    expect(preferences.getState().preferences).toMatchObject({
      theme: "dark",
      editorLevel: "advanced",
    });
  });
});

describe("registriesForTest (#2011)", () => {
  it("gives what the window gives every area: preferences, site-wide questions and the canvas", async () => {
    const { preferences, siteWide, canvas } = registriesForTest();

    expect(preferences.getState().preferences).toEqual(DEFAULT_PREFERENCES);
    expect(
      await siteWide.confirmSiteWide({
        action: "Delete Page?",
        confirm: "Delete",
        destructive: true,
        affectedPages: 2,
        skippable: false,
      }),
    ).toBe(true);
    canvas.outline("a");
    expect(canvas.calls).toEqual([["outline", "a"]]);
  });
});
