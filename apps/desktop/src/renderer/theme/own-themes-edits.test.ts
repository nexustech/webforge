import { DEFAULT_THEME, themeIdSchema } from "@webforge/model";
import { themePreset } from "@webforge/themes";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { skippedNoticesForTest } from "../testing/fixtures.js";
import { answering, BRAND, setUp } from "../testing/theme-edits.test-helper.js";
import { themeAsksForTest } from "../testing/theme-fixtures.js";
import { createOwnTheme, renameOwnTheme } from "./own-themes-edits.js";
import { setPaletteColor } from "./theme-edits.js";

/** Every key in `value`, at any depth: a replacer list that keeps all of them. */
function collectKeys(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => [key, ...collectKeys(inner)]);
}

describe("your own themes (2.23, PH2-17)", () => {
  it("creates one from a built-in theme, the site's or one of the person's own", async () => {
    const { session, labels, theme } = setUp();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    expect(await createOwnTheme(session, answering(false), bistro, "Shop")).toBe(false);
    expect(await createOwnTheme(session, answering(true), bistro, "Shop")).toBe(true);

    expect(theme()).toEqual({ ...bistro, own: { id: expect.any(String), name: "Shop" } });
    expect(labels()).toEqual(["Created theme “Shop”"]);

    // From the site's theme as it is, nothing on the page changes: nothing to ask, whatever order
    // its tokens' keys are in (a theme's reversed colours are added last, #500 review).
    await setPaletteColor(session, themeAsksForTest(), "inverse", "info", BRAND);
    const reordered = JSON.parse(
      JSON.stringify(
        theme(),
        Object.keys(theme())
          .sort()
          .concat(...collectKeys(theme())),
      ),
    ) as typeof bistro;
    expect(Object.keys(reordered)).not.toEqual(Object.keys(theme()));
    const same = answering(false);
    expect(await createOwnTheme(session, same, reordered, "Shop, reordered")).toBe(true);
    expect(same.siteWide.asked).toEqual([]);
    // From the site's theme as it is, nothing on the page changes: nothing to ask.
    const site = answering(false);
    expect(await createOwnTheme(session, site, theme(), "Shop, again")).toBe(true);
    expect(site.siteWide.asked).toEqual([]);
    expect(theme().own?.name).toBe("Shop, again");
    expect(labels()).toEqual([
      "Created theme “Shop”",
      "Changed Information colour in reversed sections",
      "Created theme “Shop, reordered”",
      "Created theme “Shop, again”",
    ]);
  });

  it("creates one at once with Ask before changes… off, saying so, and Undo brings it back (#2543)", async () => {
    const { session, theme } = setUp();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");
    const asks = answering(true);
    asks.siteWide.askFirst = false;
    const notices = skippedNoticesForTest(asks.siteWide, session);
    const before = session.history.document.getState();

    expect(await createOwnTheme(session, asks, bistro, "Shop")).toBe(true);

    expect(asks.siteWide.asked).toEqual([]);
    expect(theme().own?.name).toBe("Shop");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/^Created theme “Shop” · \d+ pages? of your site changed$/);
    session.history.undo();
    expect(session.history.document.getState()).toEqual(before);
  });

  it("keeps the site's Animations when a new theme is made from any base, asking nothing for them (5.44)", async () => {
    const site = starterSite();
    site.theme = { ...site.theme, animations: "lively" };
    const { session, theme } = setUp(site);
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    // From a preset, which has none: the site keeps moving.
    await createOwnTheme(session, answering(true), bistro, "Shop");
    expect(theme().animations).toBe("lively");
    // From one of the person's own that was kept with its own value: the site's stays.
    await createOwnTheme(session, answering(true), { ...bistro, animations: "off" }, "Calm");
    expect(theme().animations).toBe("lively");
    // A base that differs from the site's theme only in Animations changes no page: nothing asked.
    const quiet = answering(false);
    expect(await createOwnTheme(session, quiet, { ...theme(), animations: "subtle" }, "Same")).toBe(
      true,
    );
    expect(quiet.siteWide.asked).toEqual([]);
    expect(theme().animations).toBe("lively");

    // A site that never set them doesn't take a base's.
    const still = setUp(starterSite());
    await createOwnTheme(
      still.session,
      answering(true),
      { ...bistro, animations: "lively" },
      "Shop",
    );
    expect(still.theme().animations).toBeUndefined();
  });

  it("keeps the site's own colours when a new theme is made from another (#2788)", async () => {
    const site = starterSite();
    const sky = { id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    site.theme = { ...site.theme, ownColors: [sky] };
    const { session, theme } = setUp(site);
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");

    // The site's elements still use them: without them, each use would draw nothing.
    expect(await createOwnTheme(session, answering(true), bistro, "Shop")).toBe(true);
    expect(theme()).toEqual({
      ...bistro,
      ownColors: [sky],
      own: { id: expect.any(String), name: "Shop" },
    });
  });

  it("asks nothing for a new theme from the built-in one the site has, whatever its own colours (#2788)", async () => {
    const site = starterSite();
    const bistro = themePreset("bistro");
    if (bistro === undefined) throw new Error("no Bistro");
    const sky = { id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    site.theme = { ...bistro, ownColors: [sky] };
    const { session, theme } = setUp(site);

    // The outcome is the site's look as it is: the colours it keeps aren't a change.
    const same = answering(false);
    expect(await createOwnTheme(session, same, bistro, "Shop")).toBe(true);
    expect(same.siteWide.asked).toEqual([]);
    expect(theme().ownColors).toEqual([sky]);

    // Nor for a site with an empty list of its own, as one from before own colours has.
    const none = starterSite();
    none.theme = { ...bistro, ownColors: [] };
    const quiet = answering(false);
    expect(await createOwnTheme(setUp(none).session, quiet, bistro, "Shop")).toBe(true);
    expect(quiet.siteWide.asked).toEqual([]);
  });

  it("renames one: the site's theme in one step if it's that one, My themes either way", async () => {
    const { session, labels, theme } = setUp();
    await createOwnTheme(session, themeAsksForTest(), DEFAULT_THEME, "Shop");
    const own = theme().own;
    if (own === undefined) throw new Error("no own theme");
    const keep = vi.fn(async () => "Not renamed");

    await renameOwnTheme(session, { ...theme(), own }, "Corner shop", keep);
    expect(theme().own?.name).toBe("Corner shop");
    expect(labels()).toEqual(["Created theme “Shop”", "Renamed theme to “Corner shop”"]);
    // The window keeps the site's theme as it changes (register-own-themes).
    expect(keep).not.toHaveBeenCalled();

    // Another of theirs: only My themes changes.
    const other = {
      ...DEFAULT_THEME,
      own: { id: themeIdSchema.parse("theme0000000000b"), name: "B" },
    };
    expect(await renameOwnTheme(session, other, "Bakery", keep)).toBe("Not renamed");
    expect(labels()).toHaveLength(2);
    expect(keep).toHaveBeenLastCalledWith(
      expect.objectContaining({ own: { id: other.own.id, name: "Bakery" } }),
    );
  });
});
