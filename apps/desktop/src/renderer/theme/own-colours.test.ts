import { simpleModeCodes } from "@webforge/editor-ui/simple-mode";
import { countOneOffUses, DEFAULT_THEME, type OneOffUse, OWN_COLORS_MAX } from "@webforge/model";
import { hexOf } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { RED, setUp, toastsOf, whileSaving } from "../testing/theme-edits.test-helper.js";
import { type ThemeAsksForTest, themeAsksForTest } from "../testing/theme-fixtures.js";
import {
  addOneOffToOwnColors,
  addOwnColor,
  applyNearestOwnColor,
  colorFieldsOf,
  deleteOwnColor,
  ownColorUseCount,
  pagesShowing,
  renameOwnColor,
  setOwnColor,
  withOwnColor,
} from "./own-colours.js";
import { withPaletteColor } from "./theme-edits.js";

describe("your colours (TC-1b, #1218)", () => {
  const SKY = { l: 0.7, c: 0.12, h: 230 };
  const SEA = { l: 0.5, c: 0.1, h: 200 };
  /** A Section's background is a colour field; nothing else here is. */
  const isColorField = (type: string, field: string) =>
    type === "Section" && field === "lookBackground";
  /** The first Section's background on the home page. */
  const background = (session: ReturnType<typeof setUp>["session"]) => {
    const site = session.history.document.getState();
    const section = site.pages[site.homePageId]?.doc.content.find(
      (node) => node.type === "Section",
    );
    return section?.props.lookBackground;
  };
  /** Uses `id` on the first Section's background, at a shade and opacity. */
  const useOn = (session: ReturnType<typeof setUp>["session"], id: string) =>
    session.edit("props", "Used a colour", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content.find(
        (node) => node.type === "Section",
      );
      if (section !== undefined) section.props.lookBackground = `own-${id}-300/50`;
    });

  it("adds, renames and changes a colour, each one step, and a rename changes no use", async () => {
    const { session, labels, theme } = setUp();
    const sky = await addOwnColor(session, themeAsksForTest(), "Sky", SKY);
    if (sky === undefined) throw new Error("not added");
    useOn(session, sky);
    expect(await renameOwnColor(session, themeAsksForTest(), sky, "Morning sky")).toBe("changed");
    expect(await setOwnColor(session, themeAsksForTest(), sky, SEA)).toBe("changed");
    expect(theme().ownColors).toEqual([{ id: sky, name: "Morning sky", color: SEA }]);
    expect(background(session)).toBe(`own-${sky}-300/50`);
    expect(labels()).toEqual([
      "Added colour “Sky”",
      "Used a colour",
      "Renamed colour “Sky” to “Morning sky”",
      "Changed colour “Morning sky”",
    ]);
    // Nothing changed: no step.
    expect(await renameOwnColor(session, themeAsksForTest(), sky, "Morning sky")).toBe("already");
  });

  it("deletes a colour in use, giving its uses to another, in one step that undoes as one", async () => {
    const { session, labels, theme } = setUp();
    const sky = await addOwnColor(session, themeAsksForTest(), "Sky", SKY);
    const sea = await addOwnColor(session, themeAsksForTest(), "Sea", SEA);
    if (sky === undefined || sea === undefined) throw new Error("not added");
    useOn(session, sky);
    expect(ownColorUseCount(session, sky, isColorField)).toBe(1);

    expect(
      await deleteOwnColor(
        session,
        themeAsksForTest(),
        sky,
        { kind: "replace", to: sea },
        isColorField,
      ),
    ).toBe("changed");
    expect(theme().ownColors?.map(({ id }) => id)).toEqual([sea]);
    expect(background(session)).toBe(`own-${sea}-300/50`);
    expect(labels().at(-1)).toBe("Deleted colour “Sky”");

    session.history.undo();
    expect(theme().ownColors?.map(({ id }) => id)).toEqual([sky, sea]);
    expect(background(session)).toBe(`own-${sky}-300/50`);
  });

  it("deletes a colour in use, keeping each use as a one-off as it looks now", async () => {
    const { session, theme } = setUp();
    const sky = await addOwnColor(session, themeAsksForTest(), "Sky", SKY);
    if (sky === undefined) throw new Error("not added");
    useOn(session, sky);

    expect(
      await deleteOwnColor(session, themeAsksForTest(), sky, { kind: "oneOff" }, isColorField),
    ).toBe("changed");
    expect(theme().ownColors).toEqual([]);
    // Its shade worked out as a hex colour of its own, its opacity kept: no reference left.
    expect(background(session)).toMatch(/^\[#[0-9a-f]{6}\]\/50$/);
    expect(ownColorUseCount(session, sky, isColorField)).toBe(0);
  });

  it("keeps a deleted colour's uses as they look by then, when it's changed while a version is saved", async () => {
    /** The use left by deleting Sky, once `changed` to Sea or as Sea from the start. */
    const leftBy = async (start: typeof SKY, changed: boolean) => {
      const { session } = setUp();
      const sky = await addOwnColor(session, themeAsksForTest(), "Sky", start);
      if (sky === undefined) throw new Error("not added");
      useOn(session, sky);
      await whileSaving(
        ...(changed ? [(asks: ThemeAsksForTest) => setOwnColor(session, asks, sky, SEA)] : []),
        (asks) => deleteOwnColor(session, asks, sky, { kind: "oneOff" }, isColorField),
      );
      return background(session);
    };
    expect(await leftBy(SKY, true)).toBe(await leftBy(SEA, false));
    expect(await leftBy(SKY, true)).not.toBe(await leftBy(SKY, false));
  });

  it("leaves no use on a colour that's gone, when both are deleted while a version is saved", async () => {
    const { session, theme } = setUp();
    const sky = await addOwnColor(session, themeAsksForTest(), "Sky", SKY);
    const sea = await addOwnColor(session, themeAsksForTest(), "Sea", SEA);
    if (sky === undefined || sea === undefined) throw new Error("not added");
    useOn(session, sky);
    await whileSaving(
      (asks) => deleteOwnColor(session, asks, sea, { kind: "oneOff" }, isColorField),
      (asks) => deleteOwnColor(session, asks, sky, { kind: "replace", to: sea }, isColorField),
    );
    expect(theme().ownColors).toEqual([]);
    expect(background(session)).toMatch(/^\[#[0-9a-f]{6}\]\/50$/);
  });
});

describe("colorFieldsOf (#1218)", () => {
  const library = {
    components: {
      Card: {
        fields: {
          lookColor: { kind: "color" },
          title: { kind: "text" },
          items: {
            kind: "list",
            fields: { iconColor: { kind: "color" }, label: { kind: "text" } },
          },
        },
      },
    },
  } as unknown as Parameters<typeof colorFieldsOf>[0];
  const isColorField = colorFieldsOf(library);

  it("finds a type's colour fields, and a list item's as <list>.<field>", () => {
    expect(isColorField("Card", "lookColor")).toBe(true);
    expect(isColorField("Card", "items.iconColor")).toBe(true);
    expect(isColorField("Card", "title")).toBe(false);
    expect(isColorField("Card", "items.label")).toBe(false);
    expect(isColorField("Card", "title.iconColor")).toBe(false);
    expect(isColorField("Unknown", "lookColor")).toBe(false);
  });
});

describe("a one-off made one of your colours (TC-3, #1221)", () => {
  /** A Section's background is a colour field; nothing else here is. */
  const isColorField = (type: string, field: string) =>
    type === "Section" && field === "lookBackground";
  /** Two Sections on the home page, with one-off `#1f6feb` at half and at full opacity. */
  const twoUses = (session: ReturnType<typeof setUp>["session"]) =>
    session.edit("props", "Used a colour twice", (draft) => {
      const home = draft.pages[draft.homePageId];
      if (home === undefined) return;
      home.doc.content.push(
        { type: "Section", props: { id: "one", lookBackground: "[#1f6feb]/50", content: [] } },
        { type: "Section", props: { id: "two", lookBackground: "[#1f6feb]", content: [] } },
      );
    });
  const backgrounds = (session: ReturnType<typeof setUp>["session"]) => {
    const site = session.history.document.getState();
    return (site.pages[site.homePageId]?.doc.content ?? [])
      .filter((node) => node.props.id === "one" || node.props.id === "two")
      .map((node) => node.props.lookBackground);
  };

  it("adds it, named, and makes every use a reference, keeping opacity, in one step undo reverses", async () => {
    const { session, labels, theme } = setUp();
    twoUses(session);
    const site = () => session.history.document.getState();
    expect(countOneOffUses(site(), "#1f6feb", isColorField)).toBe(2);
    const before = theme().ownColors ?? [];

    const id = await addOneOffToOwnColors(
      session,
      themeAsksForTest(),
      "#1f6feb",
      " Ocean ",
      isColorField,
    );
    if (id === undefined) throw new Error("not added");

    expect(theme().ownColors?.at(-1)).toMatchObject({ id, name: "Ocean" });
    expect(backgrounds(session)).toEqual([`own-${id}/50`, `own-${id}`]);
    expect(countOneOffUses(site(), "#1f6feb", isColorField)).toBe(0);
    expect(labels()).toEqual(["Used a colour twice", "Made “Ocean” one of your colours"]);

    session.history.undo();
    expect(theme().ownColors ?? []).toEqual(before);
    expect(backgrounds(session)).toEqual(["[#1f6feb]/50", "[#1f6feb]"]);
  });

  it("keeps the colour as it looks: its code comes back from the colour added", async () => {
    const { session, theme } = setUp();
    twoUses(session);
    const id = await addOneOffToOwnColors(
      session,
      themeAsksForTest(),
      "#1f6feb",
      "Ocean",
      isColorField,
    );
    const added = theme().ownColors?.find((each) => each.id === id);
    if (added === undefined) throw new Error("not added");
    expect(hexOf(added.color)).toBe("#1f6feb");
  });

  it("adds nothing when the theme has as many colours as it takes", async () => {
    const { session, labels } = setUp();
    session.edit("root", "Filled the list", (draft) => {
      draft.theme.ownColors = Array.from({ length: OWN_COLORS_MAX }, (_, n) => ({
        id: `c${String.fromCharCode(97 + (n % 26))}${String.fromCharCode(97 + Math.floor(n / 26))}`,
        name: `Colour ${n + 1}`,
        color: { l: 0.5, c: 0.1, h: 200 },
      }));
    });
    twoUses(session);
    expect(
      await addOneOffToOwnColors(session, themeAsksForTest(), "#1f6feb", "Ocean", isColorField),
    ).toBeUndefined();
    expect(labels().at(-1)).toBe("Used a colour twice");
  });

  it("takes no more than it can, when two are added while a version is saved", async () => {
    const { session, labels, theme } = setUp();
    session.history.run("Nearly full", (site) => {
      site.theme.ownColors = Array.from({ length: OWN_COLORS_MAX - 1 }, (_, n) => ({
        id: `c${n}`,
        name: `Colour ${n}`,
        color: RED,
      }));
    });
    twoUses(session);
    const steps = labels().length;

    const [sea, oneOff] = await whileSaving(
      (asks) => addOwnColor(session, asks, "Sea", RED),
      (asks) => addOneOffToOwnColors(session, asks, "#1f6feb", "Blue", isColorField),
    );
    expect(sea).toBeDefined();
    expect(oneOff).toBeUndefined();
    expect(theme().ownColors).toHaveLength(OWN_COLORS_MAX);
    expect(labels()).toHaveLength(steps + 1);
    // Its uses are left as they were.
    expect(backgrounds(session)).toEqual(["[#1f6feb]/50", "[#1f6feb]"]);
  });
});

describe("a one-off given the nearest of your colours (TC-4, #1222)", () => {
  const isColorField = (type: string, field: string) =>
    type === "Section" && field === "lookBackground";
  const twoUses = (session: ReturnType<typeof setUp>["session"]) =>
    session.edit("props", "Used a colour twice", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.push(
        { type: "Section", props: { id: "one", lookBackground: "[#1f6feb]/50", content: [] } },
        { type: "Section", props: { id: "two", lookBackground: "[#1f6feb]", content: [] } },
      );
    });
  const backgrounds = (session: ReturnType<typeof setUp>["session"]) => {
    const site = session.history.document.getState();
    return (site.pages[site.homePageId]?.doc.content ?? [])
      .filter((node) => node.props.id === "one" || node.props.id === "two")
      .map((node) => node.props.lookBackground);
  };

  it("gives every use the nearest, keeping opacity, in one step undo reverses", async () => {
    const { session, labels, theme } = setUp();
    const said = toastsOf(session);
    const sky = await addOwnColor(session, themeAsksForTest(), "Sky", { l: 0.6, c: 0.17, h: 260 });
    await addOwnColor(session, themeAsksForTest(), "Brick", { l: 0.5, c: 0.16, h: 30 });
    twoUses(session);
    const themeBefore = theme();

    expect(
      await applyNearestOwnColor(session, themeAsksForTest(), "#1f6feb", isColorField, true),
    ).toBe("Sky");
    expect(backgrounds(session)).toEqual([`own-${sky}/50`, `own-${sky}`]);
    // No hex in the step: its label is kept, and shows in Simple mode too (#1738).
    expect(labels().at(-1)).toBe("Used “Sky” in place of a colour outside your theme");
    // Its toast says how far it reached, with Undo (LF-15): both uses are on the home page.
    expect(said.at(-1)).toBe("“Sky” used in place of #1f6feb on 1 page");
    // Nothing in the theme changed.
    expect(theme()).toEqual(themeBefore);

    session.history.undo();
    expect(backgrounds(session)).toEqual(["[#1f6feb]/50", "[#1f6feb]"]);
  });

  it("changes nothing, with no step, when the nearest is deleted while a version is saved", async () => {
    const { session, labels } = setUp();
    const said = toastsOf(session);
    const sky = await addOwnColor(session, themeAsksForTest(), "Sky", { l: 0.6, c: 0.17, h: 260 });
    if (sky === undefined) throw new Error("not added");
    twoUses(session);

    const [, used] = await whileSaving<unknown>(
      (asks) => deleteOwnColor(session, asks, sky, { kind: "oneOff" }, isColorField),
      (asks) => applyNearestOwnColor(session, asks, "#1f6feb", isColorField, true),
    );
    expect(used).toBeUndefined();
    expect(backgrounds(session)).toEqual(["[#1f6feb]/50", "[#1f6feb]"]);
    expect(labels().at(-1)).toBe("Deleted colour “Sky”");
    expect(said).toEqual([]);
  });

  it("names no hex in Simple mode's toast (#1738)", async () => {
    const { session, labels } = setUp();
    const said = toastsOf(session);
    await addOwnColor(session, themeAsksForTest(), "Sky", { l: 0.6, c: 0.17, h: 260 });
    twoUses(session);

    expect(
      await applyNearestOwnColor(session, themeAsksForTest(), "#1f6feb", isColorField, false),
    ).toBe("Sky");
    expect(said.at(-1)).toBe("“Sky” used in place of a colour outside your theme on 1 page");
    expect(simpleModeCodes([String(said.at(-1)), labels().at(-1) ?? ""])).toEqual([]);
  });

  it("counts the pages that show its uses, each once (PR 1324's review)", () => {
    const site = starterSite();
    const home = site.homePageId;
    const all = Object.keys(site.pages).length;
    const use = (on: OneOffUse["on"], nodeId = "n"): OneOffUse => ({ on, nodeId, field: "f" });
    expect(all).toBeGreaterThan(1);
    expect(pagesShowing(site, [])).toBe(0);
    expect(pagesShowing(site, [use(home), use(home, "m")])).toBe(1);
    expect(pagesShowing(site, [use("footer"), use(home)])).toBe(all);
    // A page that hides the Header doesn't show its uses.
    const page = site.pages[home];
    if (page === undefined) throw new Error("no home page");
    page.settings.hideHeader = true;
    expect(pagesShowing(site, [use("header")])).toBe(all - 1);
  });

  it("changes nothing while the person has none of their own colours", async () => {
    const { session, labels } = setUp();
    twoUses(session);
    expect(
      await applyNearestOwnColor(session, themeAsksForTest(), "#1f6feb", isColorField, true),
    ).toBeUndefined();
    expect(labels().at(-1)).toBe("Used a colour twice");
  });
});

describe("a colour being chosen, as its change would make the theme (5.30)", () => {
  it("sets a reversed section's colour, and one of your colours", () => {
    expect(
      withPaletteColor(DEFAULT_THEME, "inverse", "base-100", RED).inverse?.["base-100"],
    ).toEqual(RED);
    const theme = {
      ...DEFAULT_THEME,
      ownColors: [{ id: "csky", name: "Sky", color: { l: 0.7, c: 0.12, h: 230 } }],
    };
    expect(withOwnColor(theme, "csky", RED).ownColors?.[0]?.color).toEqual(RED);
    expect(theme.ownColors[0]?.color).toEqual({ l: 0.7, c: 0.12, h: 230 });
  });
});
