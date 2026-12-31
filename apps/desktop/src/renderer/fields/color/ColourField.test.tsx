// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type EditorLevel, type FieldSpec, fieldOff } from "@webforge/editor-ui";
import { atLevel, simpleModeCodesIn } from "@webforge/editor-ui/simple-mode";
import { t as appText, reason } from "@webforge/i18n";
import {
  copiedNodeId,
  DEFAULT_THEME,
  type Ground,
  type NodeDoc,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
  type TextStyle,
} from "@webforge/model";
import { runRule, SITE_CHECK_RULES } from "@webforge/site-check";
import { siteLibrary } from "@webforge/site-components";
import { describedText } from "@webforge/test-utils";
import { contrastNeeded, contrastRatio, hexToOklch } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import { savingFirstForTest, sessionWith, siteWideForTest } from "../../testing/fixtures.js";
import {
  AddToColours,
  ColourField,
  colourRefName,
  type OneOffToOwn,
  shownRatio,
} from "./ColourField.js";
import { colourField } from "./field.js";

afterEach(cleanup);

const FIELD: FieldSpec<"color"> = {
  kind: "color",
  label: "Colour",
  options: [
    { label: "Text colour", value: "default" },
    { label: "Primary", value: "primary" },
    { label: "Secondary", value: "secondary" },
    { label: "Accent", value: "accent" },
  ],
};

const thereOn = ({
  palette = "colors",
  text = "base-content",
  ...ground
}: NonNullable<Parameters<typeof setUp>[1]>["on"] & {}) =>
  ({ palette, rest: { text, ...ground, by: "background" } }) as const;

function setUp(
  value: string,
  options: {
    readonly textStyles?: readonly TextStyle[];
    /** What it's drawn on, with the text's colour there and its palette: the page's unless said. */
    readonly on?: Ground & { readonly text?: string; readonly palette?: "colors" | "inverse" };
    readonly graphic?: boolean;
    readonly name?: string;
    readonly site?: SiteDoc;
    readonly themeOnly?: boolean;
    readonly toOwn?: OneOffToOwn;
    /** The field's own `disabled`, as its row passes it. */
    readonly disabled?: boolean;
    /** Advanced unless said: most of these check the ratio or the hex code it shows. */
    readonly level?: EditorLevel;
  } = {},
) {
  const session = sessionWith(options.site);
  const onChange = vi.fn();
  const onCommit = vi.fn();
  render(
    <>
      <span id="label">Colour</span>
      <ColourField
        id="field-color"
        labelId="label"
        name={options.name ?? "color"}
        field={FIELD}
        value={value}
        onChange={onChange}
        onCommit={onCommit}
        {...fieldOff(options.disabled === true ? reason("shell.disabled.layoutLocked") : undefined)}
        session={session}
        themeOnly={options.themeOnly}
        toOwn={options.toOwn}
        use={
          options.textStyles === undefined && options.graphic === undefined
            ? undefined
            : () => ({ graphic: options.graphic === true, styles: options.textStyles ?? [] })
        }
        there={
          options.on === undefined ? undefined : () => [thereOn(options.on ?? { on: "base-100" })]
        }
      />
    </>,
    { wrapper: atLevel(options.level ?? "advanced") },
  );
  const swatch = (name: string) =>
    screen
      .getByRole("radio", { name })
      .querySelector<HTMLElement>("[data-swatch]")
      ?.style.getPropertyValue("--swatch");
  const names = () =>
    [...(document.getElementById("field-color")?.querySelectorAll('[role="radio"]') ?? [])].map(
      (radio) => radio.textContent,
    );
  return { session, onChange, onCommit, swatch, names };
}

// A shared section with a grey heading that reads on the page, not on the stripe (#3026).
const HOURS = "hours" as SharedSectionId;
const ABOUT = "about" as PageId;
const copy = (id: string) => ({
  type: SHARED_COPY_TYPE,
  props: { id, sharedSectionId: HOURS },
});
const spacer = { type: "Section", props: { id: "spacer", content: [] } };
const siteWith = (home: NodeDoc[], about: NodeDoc[], rhythm: "alternating" | "plain") => {
  const site = starterSite();
  const page = site.pages[site.homePageId];
  if (page === undefined) throw new Error("No home page");
  site.theme.sections = { rhythm };
  site.theme.colors["base-100"] = hexToOklch("#ffffff");
  site.theme.colors["base-200"] = hexToOklch("#999999");
  // Reads on the page, not on the stripe.
  const heading = { id: "heading", text: "Hours", color: "[#666666]" };
  const section = {
    type: "Section",
    props: { id: "shared", content: [{ type: "Heading", props: heading }] },
  };
  site.sharedSections[HOURS] = { id: HOURS, name: "Hours", section };
  site.pages[ABOUT] = {
    ...page,
    id: ABOUT,
    slug: "about",
    doc: { ...page.doc, content: about },
  };
  page.doc.content = home;
  return site;
};

describe("ColourField (1.37, UX-25, ADR 0009)", () => {
  it("shows each theme colour in the site's own colour, by its glossary name", () => {
    const { session, swatch, names } = setUp("default");

    expect(names()).toEqual(["Text", "Brand", "Accent", "Second accent", "Another colour…"]);
    expect(swatch("Brand")).toBe("oklch(45% 0.24 277.023)");
    act(() =>
      session.edit("root", "Changed theme colours", (draft) => {
        draft.theme.colors.primary = { l: 0.5, c: 0.2, h: 30 };
      }),
    );
    expect(swatch("Brand")).toBe("oklch(50% 0.2 30)");
  });

  it("makes one change of a choice, storing a colour ref, the text colour as the element's own", async () => {
    const { onChange, onCommit } = setUp("primary-300/80");

    await userEvent.click(screen.getByRole("radio", { name: "Accent" }));
    // Another role keeps the opacity.
    expect(onChange).toHaveBeenLastCalledWith("secondary/80");
    expect(onCommit).toHaveBeenCalledOnce();
    cleanup();

    const plain = setUp("primary");
    await userEvent.click(screen.getByRole("radio", { name: "Text" }));
    expect(plain.onChange).toHaveBeenLastCalledWith("default");
  });

  it("offers the colour roles' shades, and an opacity for any colour", async () => {
    const { onChange } = setUp("primary");

    await userEvent.click(screen.getByRole("radio", { name: "Shade 300" }));
    expect(onChange).toHaveBeenLastCalledWith("primary-300");
    fireEvent.change(screen.getByLabelText("Opacity"), { target: { value: "80" } });
    expect(onChange).toHaveBeenLastCalledWith("primary/80");
    cleanup();

    // The text colour has no shades; 100% is no opacity at all.
    const text = setUp("base-content/70");
    expect(screen.queryByRole("radio", { name: "Shade 300" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Opacity"), { target: { value: "100" } });
    expect(text.onChange).toHaveBeenLastCalledWith("default");
  });

  it("offers your colours under their own heading, with their shades and opacity (TC-1b)", async () => {
    const { session, onChange, names, swatch } = setUp("primary/80");
    act(() =>
      session.edit("root", "Added colour 'Sky'", (draft) => {
        draft.theme.ownColors = [
          { id: "csky", name: "Sky", color: { l: 0.7, c: 0.12, h: 230 } },
          { id: "csea", name: "Sea", color: { l: 0.5, c: 0.1, h: 200 } },
        ];
      }),
    );
    expect(names()).toEqual([
      "Text",
      "Brand",
      "Accent",
      "Second accent",
      "Another colour…",
      "Sky",
      "Sea",
    ]);
    expect(screen.getByText("Your colours")).toBeDefined();
    expect(swatch("Sky")).toBe("oklch(70% 0.12 230)");

    // Chosen, it keeps the opacity; then a shade of it.
    await userEvent.click(screen.getByRole("radio", { name: "Sky" }));
    expect(onChange).toHaveBeenLastCalledWith("own-csky/80");
    cleanup();

    const shaded = setUp("own-csky-300/80");
    act(() =>
      shaded.session.edit("root", "Added colour 'Sky'", (draft) => {
        draft.theme.ownColors = [{ id: "csky", name: "Sky", color: { l: 0.7, c: 0.12, h: 230 } }];
      }),
    );
    expect(screen.getByRole("radio", { name: "Sky" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("radio", { name: "Shade 700" }));
    expect(shaded.onChange).toHaveBeenLastCalledWith("own-csky-700/80");
  });

  it("shows a colour no longer in the theme as the field has it, with no shades", () => {
    const { names } = setUp("own-cgone-300");
    expect(names()).toEqual([
      "Text",
      "Brand",
      "Accent",
      "Second accent",
      "Another colour…",
      "A colour no longer in your theme",
    ]);
    expect(screen.queryByRole("radio", { name: "Shade 300" })).toBeNull();
  });

  it("starts another colour from what the field draws in a reversed section (#2946)", async () => {
    const site = starterSite();
    // Dark on a dark surface there: as text it's drawn lighter, as a background as it was chosen.
    site.theme.ownColors = [{ id: "cnavy", name: "Navy", color: hexToOklch("#1b2a5c") }];
    const started = async (name: string) => {
      const { onChange } = setUp("own-cnavy", {
        site,
        on: { on: "base-100", palette: "inverse" },
        name,
      });
      await userEvent.click(screen.getByRole("radio", { name: "Another colour…" }));
      cleanup();
      return onChange.mock.lastCall?.[0];
    };
    for (const name of ["lookBackground", "lookGradientFrom", "lookHoverColor"]) {
      expect(await started(name), name).toBe("[#1b2a5c]");
    }
    for (const name of ["lookColor", "lookBorderColor"]) {
      const start = await started(name);
      expect(start, name).toMatch(/^\[#[0-9a-f]{6}\]$/);
      expect(start, name).not.toBe("[#1b2a5c]");
    }
  });

  it("offers another colour in Simple mode too, marked off the theme (TC-2, #1219)", async () => {
    // It starts from the colour shown now: the brand colour, at the same opacity.
    const { onChange } = setUp("primary/50", { level: "simple" });
    await userEvent.click(screen.getByRole("radio", { name: "Another colour…" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.stringMatching(/^\[#[0-9a-f]{6}\]\/50$/));
    expect(onChange).not.toHaveBeenLastCalledWith("[#000000]/50");
    cleanup();

    // Its hex code can be typed in either mode (5.26, product/18).
    const custom = setUp("[#1f6feb]/50", { level: "simple" });
    expect(custom.swatch("Another colour…")).toBe("#1f6feb");
    expect(screen.getByText(/Off the theme/)).toBeTruthy();
    // Its opacity, as a theme colour's.
    expect((screen.getByLabelText("Opacity") as HTMLSelectElement).value).toBe("50");
    // Webforge's picker (5.26): one change, one step, once it closes.
    await userEvent.click(screen.getByRole("button", { name: "Another colour" }));
    const code = screen.getByRole("textbox", { name: "Hex code" });
    await userEvent.clear(code);
    await userEvent.type(code, "#ff8800{Enter}");
    expect(custom.onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Another colour" }));
    expect(custom.onChange).toHaveBeenCalledOnce();
    expect(custom.onChange).toHaveBeenLastCalledWith("[#ff8800]/50");
    expect(custom.onCommit).toHaveBeenCalledOnce();
    // And back to a theme colour, in one click.
    await userEvent.click(screen.getByRole("radio", { name: "Brand" }));
    expect(custom.onChange).toHaveBeenLastCalledWith("primary/50");
  });

  it("suggests the nearest shade of a one-off that reads, and takes it in one step (TC-2)", async () => {
    // A pale pink, hard to read on the page's white.
    const { onChange, onCommit } = setUp("[#f5d0c5]");
    expect(screen.getByText(/Hard to read/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Use a darker shade Colour" }));

    const stored = onChange.mock.lastCall?.[0] as string;
    const hex = /^\[(#[0-9a-f]{6})\]$/.exec(stored)?.[1] ?? "";
    expect(hex).not.toBe("");
    expect(contrastRatio(hexToOklch(hex), DEFAULT_THEME.colors["base-100"])).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("can't be changed while its field is disabled, and offers nothing to do then (#2140)", () => {
    const toOwn: OneOffToOwn = {
      uses: () => 2,
      add: vi.fn(async () => true),
      declined: createStore<readonly string[]>(() => []),
      saving: siteWideForTest(),
    };
    // A one-off hard to read: on, it offers a shade, its opacity and Add to Your Colours.
    setUp("[#f5d0c5]", { disabled: true, toOwn });

    // What's wrong still shows.
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
    for (const swatch of screen.getAllByRole("radio")) {
      expect((swatch as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByLabelText("Opacity") as HTMLSelectElement).disabled).toBe(true);
    // The colour picker's swatch, which opens its dialog.
    const pickers = screen
      .getAllByRole("button")
      .filter((button) => button.getAttribute("aria-haspopup") === "dialog");
    expect(pickers).toHaveLength(1);
    expect((pickers[0] as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /shade/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Your Colours/ })).toBeNull();
  });

  it("suggests no shade for a one-off that reads", () => {
    setUp("[#1a3d2e]");

    expect(screen.queryByText(/Hard to read/)).toBeNull();
    expect(screen.queryByRole("button", { name: /shade/ })).toBeNull();
  });

  it("offers the theme's colours only for a look, which holds no one-off (ADR 0009)", () => {
    const { names } = setUp("primary", { themeOnly: true });

    expect(names()).not.toContain("Another colour…");
    expect(screen.queryByRole("button", { name: "Another colour" })).toBeNull();
  });

  it("offers the site's one-off colours in its picker, read from the site (TC-2)", async () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content.push({ type: "Heading", props: { id: "used", color: "[#c0392b]" } });
    setUp("[#1f6feb]", { site });

    await userEvent.click(screen.getByRole("button", { name: "Another colour" }));

    const offered = screen.getByRole("list", { name: "Colours on this site" });
    expect(
      [...offered.querySelectorAll("button")].map((each) => each.getAttribute("aria-label")),
    ).toEqual(["#c0392b"]);
  });

  it("warns when the colour is hard to read on the page, by the text's size", () => {
    // A colour between 3:1 and 4.5:1 on the page: fine for a large heading only. A grey of its
    // own, since the presets' colours all pass AA for text or fail even for headings (#312).
    const middling = "[#808080]";
    const ratio = contrastRatio(hexToOklch("#808080"), DEFAULT_THEME.colors["base-100"]);
    expect(ratio).toBeGreaterThanOrEqual(3);
    expect(ratio).toBeLessThan(4.5);

    setUp("primary");
    expect(screen.queryByText(/Hard to read/)).toBeNull();
    cleanup();
    // Opacity counts: the brand colour at 20% hardly shows.
    setUp("primary/20");
    expect(screen.getByText(/Hard to read on the page/)).toBeTruthy();
    cleanup();
    setUp(middling, { textStyles: ["h1"] });
    expect(screen.queryByText(/Hard to read/)).toBeNull();
    cleanup();
    setUp(middling, { textStyles: ["body"] });
    expect(screen.getByText(/less than the 4\.5:1 this text needs/)).toBeTruthy();
  });

  it("warns with no ratio in Simple mode (#1738)", () => {
    const simple = { level: "simple" as const };
    setUp("[#808080]", { ...simple, textStyles: ["body"] });
    expect(screen.getByText("Hard to read on the page.")).toBeTruthy();
    expect(simpleModeCodesIn(document.body)).toEqual([]);
    cleanup();
    // An icon's or a logo's: in words too.
    setUp("primary/20", { ...simple, graphic: true });
    expect(screen.getByText("Hard to see on the page.")).toBeTruthy();
  });

  it("measures on what the text is drawn on: the brand colour on a brand background (#670)", () => {
    setUp("primary", { on: { on: "primary" } });
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
    cleanup();
    // Over a section's background picture: its colours can't be known, so nothing is said.
    setUp("primary", { on: { on: "primary/60", behind: "picture" } });
    expect(screen.queryByText(/Hard to read/)).toBeNull();
  });

  it("measures *Text* as the colour it's drawn in on a Background (#2974)", () => {
    const { colors } = DEFAULT_THEME;
    // A Brand on which the page's text can't be read, and Brand's own can.
    expect(contrastRatio(colors["base-content"], colors.primary)).toBeLessThan(4.5);
    setUp("default", { on: { on: "primary" } });
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
    cleanup();
    setUp("default", { on: { on: "primary", text: "primary-content" } });
    expect(screen.queryByText(/Hard to read/)).toBeNull();
    cleanup();
    // One the theme's CSS works out (#2974): the shade's, not the page's.
    setUp("default", { on: { on: "primary-900" } });
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
    cleanup();
    setUp("default", { on: { on: "primary-900", text: "on-primary-900" } });
    expect(screen.queryByText(/Hard to read/)).toBeNull();
    cleanup();
    // Measured, not skipped: nothing reads on both ends of this gradient.
    setUp("default", { on: { on: "[#ffffff]", to: "[#000000]", text: "on-ffffff--000000" } });
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
    cleanup();
    // One chosen is measured as itself.
    setUp("primary", { on: { on: "primary", text: "primary-content" } });
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
  });

  it("finds that colour for the element selected on the page (#2974)", () => {
    const warns = (section: object, own: object = {}) => {
      const site = structuredClone(starterSite());
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      home.doc.content = [
        {
          type: "Section",
          props: {
            id: "s",
            ...section,
            content: [{ type: "Heading", props: { id: "h", text: "Hours", ...own } }],
          },
        },
      ];
      const session = sessionWith(site);
      session.select("h");
      const Field = colourField({ session, toOwn: undefined });
      render(
        <Field
          id="field-color"
          labelId="label"
          name="color"
          field={FIELD}
          value="default"
          onChange={vi.fn()}
          onCommit={vi.fn()}
          {...fieldOff(undefined)}
        />,
        { wrapper: atLevel("advanced") },
      );
      const found = screen.queryByText(/Hard to read/) !== null;
      cleanup();
      return found;
    };
    expect(warns({})).toBe(false);
    expect(warns({ lookBackground: "primary" })).toBe(false);
    expect(warns({}, { lookBackground: "primary" })).toBe(false);
    // *Text* in one of its two colour fields isn't the colour chosen in the other.
    expect(warns({ lookBackground: "primary" }, { lookColor: "primary" })).toBe(false);
    // A Text colour chosen for the section is what it's drawn in.
    expect(warns({ lookBackground: "primary", lookColor: "primary" })).toBe(true);
  });

  it("measures it on the stripe the page has there, and on what shows through (#3026)", () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    // A second surface no grey text reads on, which every second section has.
    site.theme.sections = { rhythm: "alternating" };
    site.theme.colors["base-100"] = hexToOklch("#ffffff");
    site.theme.colors["base-200"] = hexToOklch("#999999");
    const sectionOf = (id: string, props: object = {}) => ({
      type: "Section",
      props: {
        id,
        ...props,
        content: [{ type: "Heading", props: { id: `${id}-heading`, text: "Hours" } }],
      },
    });
    home.doc.content = [
      sectionOf("odd"),
      sectionOf("off", { hidden: true }),
      sectionOf("even"),
      sectionOf("faint", { lookBackground: "[#000000]/50" }),
    ];
    const session = sessionWith(site);
    const Field = colourField({ session, toOwn: undefined });
    const warns = (section: string) => {
      session.select(`${section}-heading`);
      render(
        <Field
          id="field-color"
          labelId="label"
          name="color"
          field={FIELD}
          value="[#666666]"
          onChange={vi.fn()}
          onCommit={vi.fn()}
          {...fieldOff(undefined)}
        />,
        { wrapper: atLevel("advanced") },
      );
      const found = screen.queryByText(/Hard to read/) !== null;
      cleanup();
      return found;
    };
    expect(["odd", "even", "faint"].map(warns)).toEqual([false, true, true]);
  });

  it("measures a shared section where it's hardest to read, from each page that has it, as Site Check does (#3026)", () => {
    const warned = (site: SiteDoc, pageId: PageId, copyId: string) => {
      const session = sessionWith(site);
      session.showPage(pageId);
      session.select(copiedNodeId(copyId, "heading"));
      const Field = colourField({ session, toOwn: undefined });
      render(
        <Field
          id="field-color"
          labelId="label"
          name="color"
          field={FIELD}
          value="[#666666]"
          onChange={vi.fn()}
          onCommit={vi.fn()}
          {...fieldOff(undefined)}
        />,
        { wrapper: atLevel("advanced") },
      );
      const panel = screen.queryByText(/Hard to read/) !== null;
      cleanup();
      const rule = SITE_CHECK_RULES.find(({ id }) => id === "contrast");
      if (rule === undefined) throw new Error("No contrast rule");
      const listed = runRule(rule, { site, catalogue: session.catalogue() }).some(
        ({ place }) => place.kind === "element" && place.nodeId === "heading",
      );
      expect(panel).toBe(listed);
      return panel;
    };
    // First on Home, second on About.
    const apart = siteWith([copy("a")], [spacer, copy("b")], "alternating");
    expect(warned(apart, apart.homePageId, "a")).toBe(true);
    expect(warned(apart, ABOUT, "b")).toBe(true);
    // Not for a draft page, which Site Check leaves out.
    const draft = siteWith([copy("a")], [spacer, copy("b")], "alternating");
    const about = draft.pages[ABOUT];
    if (about === undefined) throw new Error("No About page");
    about.settings = { ...about.settings, draft: true };
    expect(warned(draft, draft.homePageId, "a")).toBe(false);
    // Twice on one page.
    const twice = siteWith([copy("a"), copy("b")], [], "alternating");
    expect(warned(twice, twice.homePageId, "a")).toBe(true);
    // First wherever it is, or on a theme with no stripes.
    const first = siteWith([copy("a")], [copy("b")], "alternating");
    expect(warned(first, first.homePageId, "a")).toBe(false);
    const plain = siteWith([copy("a")], [spacer, copy("b")], "plain");
    expect(warned(plain, plain.homePageId, "a")).toBe(false);
  });

  it("suggests a shade that reads in every place a shared section has, and follows the site (#3026)", async () => {
    const site = siteWith([copy("a")], [spacer, copy("b")], "alternating");
    const session = sessionWith(site);
    session.select(copiedNodeId("a", "heading"));
    const Field = colourField({ session, toOwn: undefined });
    const onChange = vi.fn();
    const field = () => (
      <Field
        id="field-color"
        labelId="label"
        name="color"
        field={FIELD}
        value="[#666666]"
        onChange={onChange}
        onCommit={vi.fn()}
        {...fieldOff(undefined)}
      />
    );
    const { rerender } = render(field(), { wrapper: atLevel("advanced") });
    await userEvent.click(screen.getByRole("button", { name: /^Use a darker shade/ }));
    const shade = /#[0-9a-f]{6}/.exec(String(onChange.mock.lastCall?.[0]))?.[0] ?? "";
    // The panel's page is Home, where it's on the page's own white. A heading needs 3:1.
    expect(contrastRatio(hexToOklch(shade), hexToOklch("#999999"))).toBeGreaterThanOrEqual(3);

    // No longer second on About, it's on no stripe.
    act(() =>
      session.edit("root", "Deleted Section", (draft) => {
        draft.pages[ABOUT]?.doc.content.shift();
      }),
    );
    rerender(field());
    expect(screen.queryByText(/Hard to read/)).toBeNull();
  });

  it("measures a see-through Background's text in each place of a shared section (#3017, #2980)", () => {
    const says = (name: string, props: Readonly<Record<string, unknown>>, about: NodeDoc[]) => {
      const site = siteWith([copy("a")], about, "alternating");
      // Dark stripes: the page's dark text reads on the page, and white on them.
      site.theme.colors["base-200"] = hexToOklch("#111111");
      const heading = { type: "Heading", props: { id: "heading", text: "Hours", ...props } };
      const section = { type: "Section", props: { id: "shared", content: [heading] } };
      site.sharedSections[HOURS] = { id: HOURS, name: "Hours", section };
      const session = sessionWith(site);
      session.select(copiedNodeId("a", "heading"));
      const Field = colourField({ session, toOwn: undefined });
      render(
        <Field
          id="field"
          labelId="label"
          name={name}
          field={FIELD}
          value={props[name] ?? "default"}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          {...fieldOff(undefined)}
        />,
        { wrapper: atLevel("advanced") },
      );
      const said = screen.queryByText(/hard to read/i)?.textContent;
      cleanup();
      return said;
    };
    const everywhere = [spacer, copy("b")];
    // *Text* is another colour on the stripe, where it's measured as that one.
    expect(says("lookColor", { lookBackground: "primary/10" }, everywhere)).toBeUndefined();
    // Black, hovered: read on the page, and lost on About's stripe.
    const black = {
      lookBackground: "[#ffffff]",
      lookColor: "[#000000]",
      lookHoverColor: "primary/10",
    };
    expect(says("lookHoverColor", black, [])).toBeUndefined();
    expect(says("lookHoverColor", black, everywhere)).toMatch(/with the pointer on it/);
  });

  it("follows what's round its text and in it, though its own value stays as it is (#2980)", () => {
    const site = structuredClone(starterSite());
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    const heading = { type: "Heading", props: { id: "h", text: "Hours", lookColor: "[#ffffff]" } };
    home.doc.content = [
      { type: "Section", props: { id: "s", lookBackground: "[#000000]", content: [heading] } },
    ];
    const session = sessionWith(site);
    const show = (nodeId: string, name: string, value: string) => {
      session.select(nodeId);
      const Field = colourField({ session, toOwn: undefined });
      render(
        <Field
          id="field"
          labelId="label"
          name={name}
          field={FIELD}
          value={value}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          {...fieldOff(undefined)}
        />,
        { wrapper: atLevel("advanced") },
      );
    };
    /** Changes the page with the field still there, as Undo does. */
    const edit = (change: (section: NodeDoc) => void) =>
      act(() =>
        session.edit("props", "Edited", (draft) => {
          const [section] = draft.pages[draft.homePageId]?.doc.content ?? [];
          if (section !== undefined) change(section);
        }),
      );
    show("h", "lookColor", "[#ffffff]");
    expect(screen.queryByText(/hard to read/i)).toBeNull();
    edit(({ props }) => {
      props.lookBackground = "[#ffffff]";
    });
    expect(screen.queryByText(/hard to read/i)).not.toBeNull();
    cleanup();

    edit(({ props }) => {
      Object.assign(props, {
        lookBackground: undefined,
        lookGradientDirection: "toRight",
        lookGradientFrom: "[#000000]",
        lookGradientTo: "[#ffffff]",
        content: [{ type: "Heading", props: { id: "h", text: "" } }],
      });
    });
    show("s", "lookGradientTo", "[#ffffff]");
    expect(screen.queryByText(/hard to read/i)).toBeNull();
    edit(({ props }) => {
      props.content = [{ type: "Heading", props: { id: "h", text: "Hours" } }];
    });
    expect(screen.queryByText(/hard to read/i)).not.toBeNull();
  });

  it("suggests no shade that can't be read in another of its places (#3026)", () => {
    const site = siteWith([copy("a")], [spacer, copy("b")], "alternating");
    // Hardest to read on the page's white. A darker grey would read there, but not on the stripe.
    site.theme.colors["base-200"] = hexToOklch("#555555");
    const session = sessionWith(site);
    session.select(copiedNodeId("a", "heading"));
    const Field = colourField({ session, toOwn: undefined });
    render(
      <Field
        id="field-color"
        labelId="label"
        name="color"
        field={FIELD}
        value="[#aaaaaa]"
        onChange={vi.fn()}
        onCommit={vi.fn()}
        {...fieldOff(undefined)}
      />,
      { wrapper: atLevel("advanced") },
    );
    expect(screen.getByText(/Hard to read/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Use a (darker|lighter) shade/ })).toBeNull();
  });

  it("measures text on a gradient at its harder end, and names a colour that reads on both (CT-13)", () => {
    // From the page colour to Brand: Brand text reads at one end only.
    setUp("primary", { on: { on: "base-100", to: "primary" }, name: "lookColor" });
    expect(
      screen.getByText(/^Hard to read on the gradient: contrast 1\.0:1 at one end/),
    ).toBeTruthy();
    cleanup();

    // Between two light surfaces, Second accent's light shade fails; Text reads on both.
    setUp("accent-100", { on: { on: "base-100", to: "base-200" }, name: "lookTitleColor" });
    expect(screen.getByText(/Text reads on both ends\.$/)).toBeTruthy();
    cleanup();
  });

  it("warns under a Background, a gradient or a colour when hovered of the text on it (#2980)", () => {
    const FAR_APART = {
      lookGradientDirection: "toRight",
      lookGradientFrom: "[#000000]",
      lookGradientTo: "[#ffffff]",
    };
    /** What the field `name` of section `s` says, or of its Heading's, with `section`'s and `own` values. */
    const says = (
      name: string,
      section: Readonly<Record<string, unknown>>,
      own: Readonly<Record<string, unknown>> = {},
      {
        of = "s",
        level = "advanced",
        beside,
      }: { of?: string; level?: EditorLevel; beside?: NodeDoc } = {},
    ) => {
      const site = structuredClone(starterSite());
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      const questions = {
        type: "Accordion",
        props: {
          id: "questions",
          items: [{ type: "AccordionItem", props: { id: "q", title: "When?" } }],
        },
      };
      home.doc.content = [
        {
          type: "Section",
          props: {
            id: "s",
            ...section,
            content: [
              of === "i"
                ? {
                    type: "Icon",
                    props: { ...siteLibrary.components.Icon?.defaults, id: "i", ...own },
                  }
                : of === "t"
                  ? { type: "Text", props: { id: "t", text: "<p>Open daily</p>", ...own } }
                  : { type: "Heading", props: { id: "h", text: "Hours", ...own } },
              beside ?? questions,
            ],
          },
        },
      ];
      const session = sessionWith(site);
      session.select(of);
      const Field = colourField({ session, toOwn: undefined });
      const { container } = render(
        <Field
          id="field"
          labelId="label"
          name={name}
          field={FIELD}
          value={of === "s" ? section[name] : own[name]}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          {...fieldOff(undefined)}
        />,
        { wrapper: atLevel(level) },
      );
      const said = screen.queryByText(/hard to (read|see)/i)?.textContent;
      const codes = level === "simple" ? simpleModeCodesIn(container) : [];
      cleanup();
      expect(codes).toEqual([]);
      return said;
    };
    expect(says("lookGradientTo", FAR_APART)).toMatch(/^The text is hard to read on one end/);
    expect(says("lookGradientFrom", FAR_APART)).toBeUndefined();
    // Nothing for text that isn't published.
    expect(says("lookGradientTo", FAR_APART, { hidden: true })).toBeUndefined();
    const white = { lookBackground: "[#000000]", lookColor: "[#ffffff]" };
    expect(says("lookBackground", white)).toBeUndefined();
    expect(says("lookHoverColor", { ...white, lookHoverColor: "[#eeeeee]" })).toMatch(
      /with the pointer on it: contrast 1\.1:1, less than the 3:1/,
    );
    // In a question's pale box, though it reads on the section.
    expect(says("lookColor", white)).toMatch(
      /^Hard to read in the boxes inside it: contrast 1.*Choose another colour\.$/,
    );
    // An Icon that takes the text's colour there is a drawing, which needs less (#3009).
    const icon = (own: Readonly<Record<string, unknown>>, level: EditorLevel = "advanced") =>
      ["lookBackground", "lookHoverColor"].map((name) =>
        says(name, white, own, { of: "i", level }),
      );
    expect(icon({ lookBackground: "[#8a8a8a]" })).toEqual([undefined, undefined]);
    expect(icon({ lookBackground: "[#bbbbbb]" })[0]).toMatch(
      /^The icon on it is hard to see: contrast 1\.9:1, less than the 3:1 it needs\./,
    );
    expect(icon({ lookBackground: "[#bbbbbb]" }, "simple")[0]).toMatch(
      /^The icon on it is hard to see\. Choose/,
    );
    expect(icon({ lookHoverColor: "[#bbbbbb]" })[1]).toMatch(
      /^The icon is hard to see with the pointer on it: contrast 1\.9:1, less than the 3:1/,
    );
    expect(icon({ lookHoverColor: "[#bbbbbb]" }, "simple")[1]).toMatch(
      /^The icon is hard to see with the pointer on it\. Choose/,
    );
    // One in a box, under a Text colour chosen round the box: where it is, not "on it" (#3091).
    const inItem = {
      type: "Icon",
      props: { ...siteLibrary.components.Icon?.defaults, id: "i", lookBackground: "[#eeeeee]" },
    };
    const item = {
      type: "AccordionItem",
      props: { id: "q", title: "", text: "", content: [inItem] },
    };
    const boxed = { type: "Accordion", props: { id: "questions", items: [item] } };
    expect(says("lookColor", white, {}, { beside: boxed })).toMatch(
      /^Icons are hard to see in the boxes inside it: contrast 1\.\d:1, less than the 3:1/,
    );
    expect(says("lookColor", white, {}, { beside: boxed, level: "simple" })).toBe(
      "Icons are hard to see in the boxes inside it. Choose another colour.",
    );
    // A gradient's says which colour to change for the one that reads: not the gradient's (#3017).
    const near = { ...FAR_APART, lookGradientFrom: "[#eeeeee]", lookGradientTo: "[#dddddd]" };
    expect(says("lookGradientTo", white, near, { of: "t" })).toMatch(
      /it needs\. As the text's colour, Text reads on both ends\.$/,
    );
    expect(says("lookGradientTo", white, near, { of: "t", level: "simple" })).toBe(
      "The text is hard to read on one end of the gradient. As the text's colour, Text reads on both ends.",
    );
    // On an element's own, unless its own Colour field says it: a Heading's does.
    const pale = { lookBackground: "[#eeeeee]" };
    expect(says("lookBackground", white, pale, { of: "h" })).toBeUndefined();
    expect(says("lookBackground", white, pale)).toBeUndefined();
    // Simple mode has no ratio (UI rules §8.3).
    expect(says("lookGradientTo", FAR_APART, {}, { level: "simple" })).not.toMatch(/:1/);
    expect(says("lookColor", white, {}, { level: "simple" })).not.toMatch(/:1/);
  });

  it("neither warns of nor offers a shade for a colour that's no text's or drawing's (#2945)", () => {
    // On the page a background in the same colour is as low as contrast goes.
    const pale = { on: "[#f5d0c5]" };
    for (const level of ["simple", "advanced"] as const) {
      for (const name of [
        "lookBackground",
        "lookGradientFrom",
        "lookGradientTo",
        "lookBorderColor",
        "lookHoverColor",
      ]) {
        setUp("[#f5d0c5]", { name, level, on: pale });
        expect(screen.queryByText(/Hard to/), `${name} in ${level}`).toBeNull();
        expect(screen.queryByRole("button", { name: /shade/ }), `${name} in ${level}`).toBeNull();
        cleanup();
      }
      // The same colour as text says so, and offers the shade.
      setUp("[#f5d0c5]", { name: "lookTitleColor", level, on: pale });
      expect(screen.getByText(/Hard to read/)).toBeTruthy();
      expect(screen.getByRole("button", { name: /shade/ })).toBeTruthy();
      cleanup();
    }
  });

  it("names a suggested colour as people see it", () => {
    expect(colourRefName("base-content")).toBe("Text");
    expect(colourRefName("primary-100")).toBe("Brand, shade 100");
    expect(colourRefName("[#1f6feb]")).toBe("[#1f6feb]");
  });

  it("holds an icon's or a logo's colour to graphics' 3:1, in words that say so (#670)", () => {
    // A grey between 3:1 and 4.5:1: too faint for body text, enough for an icon.
    setUp("[#808080]", { textStyles: ["body"], graphic: true });
    expect(screen.queryByText(/Hard to/)).toBeNull();
    cleanup();
    setUp("[#c0c0c0]", { graphic: true });
    expect(screen.getByText(/less than the 3:1 an icon or logo needs/)).toBeTruthy();
  });
});

describe("contrastNeeded (WCAG AA, F-DS-2)", () => {
  it("is 3:1 from 24 px, or 18.66 px when bold, and 4.5:1 below or unknown", () => {
    const theme = structuredClone(DEFAULT_THEME);
    theme.typeScale.h6 = { size: "sm", weight: 700, leading: "normal" };
    theme.typeScale.body = { size: "2xl", weight: 400, leading: "relaxed" };
    theme.typeScale.h4 = { size: "xl", weight: 700, leading: "normal" };
    theme.typeScale.h5 = { size: "xl", weight: 600, leading: "normal" };

    // A small H6 needs the full 4.5:1, bold as it is; a large body style only 3:1.
    expect(contrastNeeded(theme, ["h6"])).toBe(4.5);
    expect(contrastNeeded(theme, ["body"])).toBe(3);
    // 20 px is large only when bold.
    expect(contrastNeeded(theme, ["h4"])).toBe(3);
    expect(contrastNeeded(theme, ["h5"])).toBe(4.5);
    expect(contrastNeeded(theme, [])).toBe(4.5);
    // Large on one device and small on another: what the small one needs.
    expect(contrastNeeded(theme, ["body", "h6"])).toBe(4.5);
  });
});

describe("shownRatio", () => {
  it("rounds down, so a failing ratio never shows as the one it needs", () => {
    expect(shownRatio(4.46)).toBe("4.4");
    expect(shownRatio(2.99)).toBe("2.9");
    expect(shownRatio(4.5)).toBe("4.5");
    expect(shownRatio(21)).toBe("21.0");
  });
});

describe("ColourField's Theme's choice (2.22)", () => {
  const LOOK: FieldSpec<"color"> = {
    kind: "color",
    label: "Background",
    options: [
      { label: "Theme's", value: "theme" },
      { label: "Surface", value: "base-100" },
      { label: "Brand", value: "primary" },
    ],
  };

  /** The Appearance group's Background, showing `value`. */
  function look(value: string | undefined) {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(
      <>
        <span id="look-label">Background</span>
        <ColourField
          id="look"
          labelId="look-label"
          field={LOOK}
          value={value}
          onChange={onChange}
          onCommit={onCommit}
          session={sessionWith()}
        />
      </>,
    );
    return { onChange, onCommit };
  }

  it("is chosen while the colour is unset, with no shade or opacity, and stores `theme`", async () => {
    const { onChange, onCommit } = look(undefined);
    expect(screen.getByRole("radio", { name: "Theme's" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.queryByText("Shade")).toBeNull();
    expect(screen.queryByLabelText("Opacity")).toBeNull();

    await userEvent.click(screen.getByRole("radio", { name: "Brand" }));
    expect(onChange).toHaveBeenLastCalledWith("primary");
    cleanup();

    const again = look("primary");
    await userEvent.click(screen.getByRole("radio", { name: "Theme's" }));
    expect(again.onChange).toHaveBeenLastCalledWith("theme");
    expect(again.onCommit).toHaveBeenCalled();
    expect(onCommit).toHaveBeenCalled();
  });
});

describe("ColourField on an Icon, which offers Same as theme and Text (#3009)", () => {
  const field = siteLibrary.components.Icon?.fields.color;
  if (field?.kind !== "color") throw new Error("No colour on an Icon");
  const gradient: Ground = { on: "[#ffffff]", to: "[#000000]" };

  function icon(value: string) {
    const onChange = vi.fn();
    render(
      <>
        <span id="icon-label">Colour</span>
        <ColourField
          id="icon"
          labelId="icon-label"
          name="color"
          field={field as FieldSpec<"color">}
          value={value}
          onChange={onChange}
          onCommit={vi.fn()}
          session={sessionWith()}
          use={() => ({ graphic: true, styles: [] })}
          there={() => [
            { palette: "colors", rest: { ...gradient, text: "base-content", by: "background" } },
          ]}
        />
      </>,
    );
    const chosen = () =>
      screen
        .getAllByRole("radio")
        .filter((each) => each.getAttribute("aria-checked") === "true")
        .map((each) => each.getAttribute("aria-label") ?? each.textContent);
    return { onChange, chosen };
  }

  it("shows each as it's stored, and stores each as it's chosen", async () => {
    const text = icon("default");
    expect(text.chosen()).toEqual(["Text"]);
    // Measured, as it's drawn in the text's colour there.
    expect(screen.queryByText(/^Hard to see on the page/)).not.toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Same as theme" }));
    expect(text.onChange).toHaveBeenLastCalledWith("theme");
    cleanup();

    const themes = icon("theme");
    expect(themes.chosen()).toEqual(["Same as theme"]);
    expect(screen.queryByText(/^Hard to see on the page/)).toBeNull();
    expect(screen.queryByText("Shade")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Text" }));
    expect(themes.onChange).toHaveBeenLastCalledWith("default");
  });

  it("is the Icon's alone: Social links and a Heading don't offer it", () => {
    const offers = (type: string) => {
      const own = siteLibrary.components[type]?.fields.color;
      return own?.kind === "color" && own.options.some(({ value }) => value === "theme");
    };
    expect(["Icon", "SocialLinks", "Heading"].filter(offers)).toEqual(["Icon"]);
  });
});

describe("ColourField: a one-off made one of your colours (TC-3, #1221)", () => {
  /** A stand-in for the theme's edit: `uses` uses of every one-off, and what it was asked. */
  const toOwnWith = (uses: number, added = true) => {
    const add = vi.fn(async (_hex: string, _name: string) => added);
    const toOwn: OneOffToOwn = {
      uses: () => uses,
      add,
      declined: createStore<readonly string[]>(() => []),
      saving: siteWideForTest(),
    };
    return { toOwn, add };
  };

  it("offers it the second time it's used, named, and adds it under the name typed", async () => {
    const { toOwn, add } = toOwnWith(2);
    setUp("[#1f6feb]/50", { toOwn });
    const offer = screen.getByRole("form", { name: /used 2 times on your site/ });
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(offer.contains(name)).toBe(true);
    expect(name.value).toBe("Colour 1");

    const user = userEvent.setup({ delay: null });
    await user.clear(name);
    await user.type(name, "Ocean");
    await user.click(screen.getByRole("button", { name: "Add to Your Colours" }));

    expect(add).toHaveBeenCalledWith("#1f6feb", "Ocean");
  });

  it("offers nothing more after Not Now, for that colour, until asked again", async () => {
    const { toOwn, add } = toOwnWith(3);
    setUp("[#1f6feb]", { toOwn });
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Not Now" }));

    expect(screen.queryByRole("form")).toBeNull();
    expect(toOwn.declined.getState()).toEqual(["#1f6feb"]);
    expect(add).not.toHaveBeenCalled();
    // Asked for, it's offered again.
    await user.click(screen.getByRole("button", { name: "Add to Your Colours…" }));
    expect(screen.getByRole("form", { name: /used 3 times/ })).toBeDefined();
  });

  it("offers it for a colour used once only when asked, and says when the list is full", async () => {
    const { toOwn } = toOwnWith(1, false);
    setUp("[#1f6feb]", { toOwn });
    expect(screen.queryByRole("form")).toBeNull();
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Add to Your Colours…" }));
    await user.click(screen.getByRole("button", { name: "Add to Your Colours" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/Your colours are full/);
  });

  it("says why Add is off: no name, or waiting for a version to be saved first (#1949, #2023)", async () => {
    let added: (done: boolean) => void = () => undefined;
    render(
      <AddToColours
        uses={2}
        initialName=""
        taken={[]}
        saving={savingFirstForTest()}
        onAdd={() =>
          new Promise((done) => {
            added = done;
          })
        }
        onLater={() => undefined}
      />,
    );
    const add = screen.getByRole("button", { name: "Add to Your Colours" });
    const notNow = screen.getByRole("button", { name: "Not Now" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add)).toBe("No name yet: type one first.");
    expect(notNow.getAttribute("aria-disabled")).toBe("false");

    const user = userEvent.setup({ delay: null });
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Ocean");
    expect(add.getAttribute("aria-disabled")).toBe("false");
    await user.click(add);
    // Waiting while Version History saves a version first: both buttons say so.
    const saving = "Saving a version first.";
    expect(describedText(add)).toBe(saving);
    expect(describedText(notNow)).toBe(saving);
    await act(async () => added(true));
    expect(add.getAttribute("aria-disabled")).toBe("false");
  });

  it("refuses a name one of the person's colours has, whatever its case", async () => {
    const site = starterSite();
    site.theme.ownColors = [{ id: "cbrick", name: "Brick", color: { l: 0.5, c: 0.15, h: 30 } }];
    const { toOwn, add } = toOwnWith(2);
    setUp("[#1f6feb]", { toOwn, site });
    const user = userEvent.setup({ delay: null });
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, " brick ");
    await user.click(screen.getByRole("button", { name: "Add to Your Colours" }));

    expect(add).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "You already have a colour called “brick”. Choose another name.",
    );
    expect(name.getAttribute("aria-invalid")).toBe("true");
  });

  it("works again after an add that failed", async () => {
    const { toOwn, add } = toOwnWith(2);
    add.mockRejectedValueOnce(new Error("No version saved"));
    setUp("[#1f6feb]", { toOwn });
    const user = userEvent.setup({ delay: null });
    const button = screen.getByRole("button", { name: "Add to Your Colours" });
    await user.click(button);

    // Said, not dropped (#3138).
    expect((await screen.findByRole("alert")).textContent).toBe(appText("action.failed"));
    await vi.waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    await user.click(button);
    expect(add).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why it can't add a colour with no name, and Enter adds none (#1677)", async () => {
    const { toOwn, add } = toOwnWith(2);
    setUp("[#1f6feb]", { toOwn });
    const user = userEvent.setup({ delay: null });
    const name = screen.getByRole("textbox", { name: "Name" });
    const button = screen.getByRole("button", { name: "Add to Your Colours" });
    await user.clear(name);
    await user.type(name, "  ");

    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(button)).toBe("No name yet: type one first.");
    await user.click(button);
    await user.type(name, "{Enter}");
    expect(add).not.toHaveBeenCalled();

    await user.type(name, "Sky");
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(describedText(button)).toBe("");
  });

  it("says why it's off at once while a version is saved first, and shows it's busy after 1 s (#1949)", async () => {
    // A save before the change that takes a while: the confirmations' saving state.
    const listeners = new Set<() => void>();
    let saving = false;
    const setSaving = (next: boolean) => {
      saving = next;
      for (const listener of listeners) listener();
    };
    let saved: () => void = () => undefined;
    const add = vi.fn(async () => {
      setSaving(true);
      await new Promise<void>((resolve) => {
        saved = resolve;
      });
      setSaving(false);
      return true;
    });
    const toOwn: OneOffToOwn = {
      uses: () => 2,
      add,
      declined: createStore<readonly string[]>(() => []),
      saving: {
        savingFirst: () => saving,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    };
    setUp("[#1f6feb]", { toOwn });
    const button = screen.getByRole("button", { name: "Add to Your Colours" });
    vi.useFakeTimers();
    try {
      act(() => {
        fireEvent.click(button);
      });

      // Off, with its reason, from the first moment: never off with none (UI rules §3).
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(describedText(button)).toBe("Saving a version first.");
      // Not Now too, as it would hide a colour about to be added; pressed, the card stays.
      const later = screen.getByRole("button", { name: "Not Now" });
      expect(later.getAttribute("aria-disabled")).toBe("true");
      expect(describedText(later)).toBe("Saving a version first.");
      fireEvent.click(later);
      expect(screen.getByRole("button", { name: "Not Now" })).toBe(later);
      expect(toOwn.declined.getState()).toEqual([]);
      // The spinner and its words only after a second (§8.1).
      expect(screen.queryByText("Saving a version first…")).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByText("Saving a version first…")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }

    // Saved: the colour is added, and the button works again.
    await act(async () => {
      saved();
    });
    expect(add).toHaveBeenCalledWith("#1f6feb", "Colour 1");
    expect(screen.queryByText("Saving a version first…")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Not Now" })?.getAttribute("aria-disabled"),
    ).not.toBe("true");
  });

  it("names a new colour after those the theme has", () => {
    const site = starterSite();
    site.theme.ownColors = [{ id: "csky", name: "Colour 2", color: { l: 0.62, c: 0.14, h: 240 } }];
    setUp("[#1f6feb]", { toOwn: toOwnWith(2).toOwn, site });
    expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe(
      "Colour 3",
    );
  });

  it("offers nothing where it can't be added: without the theme's edit", () => {
    setUp("[#1f6feb]");
    expect(screen.queryByRole("button", { name: /Add to Your Colours/ })).toBeNull();
  });
});
