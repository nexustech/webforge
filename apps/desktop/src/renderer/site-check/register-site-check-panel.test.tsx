// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  type NodeDoc,
  ownDrawingKey,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
  type SiteWeights,
} from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { type ComponentLibrary, siteLibrary } from "@webforge/site-components";
import { EXTRA_ENQUIRY_TYPE, extraLibrary } from "@webforge/site-components/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore, type StoreApi } from "zustand/vanilla";
import { componentsFor } from "../../shared/component-list.js";
import { starterSite } from "../../shared/starter-site.js";
import { dateTime } from "../editor/date-time.js";
import { createEditorSession } from "../editor/editor-session.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { themeFieldOf } from "../editor/theme-field-name.js";
import type { MeasuredSite } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { createPanelRegistry, panelsInSlot } from "../shell/panels.js";
import { ownDrawingsForTest, pageSizesForTest, sessionWith } from "../testing/fixtures.js";
import { registerSiteCheckPanel, SITE_CHECK_PANEL_ID } from "./register-site-check-panel.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Site Check's recheck driven by the test rather than the clock (#552): the pause after a change on
 * fake timers, and every rule in one idle period, so a busy machine can't make it late. Returns
 * `recheck`, which runs the recheck a change has scheduled. Clicks are `fireEvent`'s then, as
 * user-event's wait on the timers.
 */
function driveRecheck() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestIdleCallback", (work: IdleRequestCallback) => {
    work({ didTimeout: false, timeRemaining: () => Number.POSITIVE_INFINITY });
    return 0;
  });
  return {
    recheck: () =>
      act(() => {
        vi.runOnlyPendingTimers();
      }),
  };
}

const ABOUT = "page-about" as PageId;

/** A site with an About page at `slug` in `folder`, holding `content`. */
function siteWith({
  slug = "about",
  folder,
  title = "About",
  content = [],
}: {
  slug?: string;
  folder?: string;
  title?: string;
  content?: NodeDoc[];
} = {}): SiteDoc {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return {
    ...site,
    settings: { ...site.settings, address: { url: "https://bakery.example" } },
    pages: {
      ...site.pages,
      [ABOUT]: {
        ...home,
        id: ABOUT,
        slug,
        title,
        ...(folder === undefined ? {} : { folder }),
        doc: { root: { props: {} }, content },
      },
    },
    pageOrder: [...site.pageOrder, ABOUT],
  };
}

function setUp(
  site: SiteDoc = siteWith(),
  ignored: readonly string[] = [],
  publishedYear?: StoreApi<number | undefined>,
  library: ComponentLibrary = siteLibrary,
  pageSizes = pageSizesForTest(),
) {
  const session = createEditorSession(() => library, site, site.homePageId);
  const drawings = ownDrawingsForTest(session);
  const panels = createPanelRegistry();
  const settings = createSettingsRegistry();
  const showSettings = vi.spyOn(settings, "show").mockResolvedValue(true);
  const showPanel = vi.spyOn(panels, "show");
  const saveIgnored = vi.fn(async () => true);
  const ignoredNow = createStore<ReadonlySet<string>>(() => new Set(ignored));
  const commands = { run: vi.fn(() => true) };
  const openGuide = vi.fn();
  const pageSettings = { show: vi.fn() };
  const remove = registerSiteCheckPanel(panels, {
    session,
    drawings,
    settings,
    commands,
    pageSettings,
    itemToShow: { setState: () => undefined },
    openGuide,
    ignored: ignoredNow,
    saveIgnored,
    ...(publishedYear === undefined ? {} : { publishedYear }),
    pageSizes,
  });
  const panel = panels.list()[0];
  if (panel === undefined) throw new Error("not registered");
  const SiteCheck = panel.component;
  render(<SiteCheck />);
  const rule = (id: string) => {
    const row = document.querySelector<HTMLElement>(`[data-rule="${id}"]`);
    if (row === null) throw new Error(`no rule ${id}`);
    return row;
  };
  return {
    session,
    drawings,
    panels,
    remove,
    saveIgnored,
    ignoredNow,
    showSettings,
    showPanel,
    commands,
    pageSettings,
    itemToShow: { setState: () => undefined },
    openGuide,
    rule,
  };
}

describe("a site with components of its own (C5, #2163)", () => {
  it("lists a link to one main found left out, on a page the canvas hasn't shown", () => {
    const { recheck } = driveRecheck();
    const own = testComponent("pricecard0000000", { label: "Price card", place: "section" });
    const props = { text: "Cakes", advanced: { anchorId: "prices" } };
    const button = testNode("Button", "button", {
      label: "See our prices",
      link: { kind: "page", pageId: ABOUT, anchor: "prices" },
    });
    const site: SiteDoc = {
      ...siteWith({
        content: [
          testNode(own.type, "own", props),
          testNode("Section", "s", { content: [button] }),
        ],
      }),
      components: { [own.id]: own },
    };
    const { drawings, rule } = setUp(site, [], undefined, componentsFor(site));
    const said = /which can't be shown on your website/;
    expect(screen.queryByText(said)).toBeNull();

    act(() => drawings.told({ [ownDrawingKey(own, props)]: { problem: "values" } }));
    recheck();
    expect(within(rule("leftOutLinks")).getByText(said)).toBeDefined();
  });
});

describe("Site Check's first-time tip (5.4a, OB-4)", () => {
  /** The panel drawn on `site`, as tall as `height` (0: the drawer closed), and what it said. */
  function drawn(site: SiteDoc, height: number) {
    const tall = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(height);
    const onMustFixSeen = vi.fn();
    const panels = createPanelRegistry();
    const remove = registerSiteCheckPanel(panels, {
      pageSizes: pageSizesForTest(),
      session: sessionWith(site),
      drawings: ownDrawingsForTest(sessionWith(site)),
      settings: createSettingsRegistry(),
      commands: { run: vi.fn(() => true) },
      pageSettings: { show: vi.fn() },
      itemToShow: { setState: () => undefined },
      openGuide: vi.fn(),
      ignored: createStore<ReadonlySet<string>>(() => new Set()),
      saveIgnored: vi.fn(async () => true),
      onMustFixSeen,
    });
    const SiteCheck = panels.list()[0]?.component;
    if (SiteCheck === undefined) throw new Error("not registered");
    render(<SiteCheck />);
    tall.mockRestore();
    remove();
    cleanup();
    return onMustFixSeen;
  }

  it("says a Must fix has been seen once the panel is on screen with one in it", () => {
    const mustFix = siteWith({ slug: "con", folder: "aux/shop" });
    expect(drawn(mustFix, 200)).toHaveBeenCalled();
    // The drawer closed, or nothing to fix: not seen.
    expect(drawn(mustFix, 0)).not.toHaveBeenCalled();
    expect(drawn(siteWith(), 200)).not.toHaveBeenCalled();
  });
});

describe("registerSiteCheckPanel (3.6, F-CHK-1)", () => {
  it("is in the bottom drawer in Simple mode, its problems under their levels, then what passed (#1164)", () => {
    const { panels, remove, rule } = setUp(siteWith({ slug: "con" }));

    expect(panelsInSlot(panels.list(), "drawer", "simple").map((panel) => panel.id)).toEqual([
      SITE_CHECK_PANEL_ID,
    ]);
    expect(screen.getByRole("heading", { name: "Must fix" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Should fix" })).toBeDefined();
    // A green dot and its verdict for a rule that passes (SP-13), in Passed after every problem.
    expect(rule("brokenLinks").dataset.status).toBe("pass");
    expect(rule("brokenLinks").textContent).toContain("Every link goes somewhere");
    const rows = [...document.querySelectorAll<HTMLElement>("[data-rule]")];
    const lastProblem = rows.findLastIndex((row) => row.dataset.status !== "pass");
    const firstPassed = rows.findIndex((row) => row.dataset.status === "pass");
    expect(lastProblem).toBeGreaterThan(-1);
    expect(firstPassed).toBeGreaterThan(lastProblem);
    const passed = screen.getByText(/^Passed \(\d+\)$/);
    expect(passed.closest("details")?.contains(rule("brokenLinks"))).toBe(true);
    // The level's own words for a screen reader, as the heading says them.
    expect(rule("deviceNames").textContent).toMatch(/^Must fix: /);

    remove();
    expect(panels.list()).toEqual([]);
  });

  it("asks for its Undo toast with each fix that changes the site (#1164)", async () => {
    const site = siteWith({ content: [{ type: "ContactForm", props: { id: "write" } }] });
    const { rule, session } = setUp(site);
    const added = vi.fn();
    session.onEntryAdded(added);

    await userEvent.click(within(rule("privacyPage")).getByRole("button", { name: /^Fix: / }));

    expect(added).toHaveBeenCalledWith(
      expect.objectContaining({ label: "Added page “Privacy”" }),
      "insert",
      true,
      undefined,
    );
  });

  it("names each Fix for what it fixes, as Ignore is named (#1164)", () => {
    const site = siteWith({
      content: [
        { type: "ContactForm", props: { id: "write" } },
        { type: "ContactForm", props: { id: "ask" } },
      ],
    });
    setUp({ ...site, settings: { ...site.settings, address: {} } });

    const names = screen
      .getAllByRole("button", { name: /^Fix: / })
      .map((button) => button.getAttribute("aria-label"));
    expect(names.length).toBeGreaterThan(2);
    expect(new Set(names).size).toBe(names.length);
  });

  it("fixes a page Windows can't save, as one undo step, and the dot turns green (R16)", () => {
    const { recheck } = driveRecheck();
    const { session, rule } = setUp(siteWith({ slug: "con", folder: "aux/shop" }));
    expect(rule("deviceNames").dataset.status).toBe("fail");
    // Its verdict counts in the singular, as plural() picks it (#1754).
    expect(rule("deviceNames").textContent).toContain(
      "1 page has a name Windows can't use as a file name",
    );
    expect(screen.getByRole("status").textContent).toMatch(/^1 must fix · /);
    // Must fix can't be ignored.
    expect(within(rule("deviceNames")).queryByRole("button", { name: /Ignore/ })).toBeNull();

    fireEvent.click(within(rule("deviceNames")).getByRole("button", { name: /^Fix: / }));

    const about = session.history.document.getState().pages[ABOUT];
    expect([about?.folder, about?.slug]).toEqual(["aux-2/shop", "con-2"]);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "Renamed the file of page “About”",
    ]);
    recheck();
    expect(rule("deviceNames").dataset.status).toBe("pass");
  });

  it("moves every page in a device-named folder together, deeper ones too", () => {
    const { recheck } = driveRecheck();
    const site = siteWith({ slug: "hours", folder: "aux/shop" });
    const about = site.pages[ABOUT];
    if (about === undefined) throw new Error("no About page");
    const cakes = { ...about, id: "page-cakes" as PageId, slug: "cakes", folder: "aux" };
    const taken = { ...about, id: "page-taken" as PageId, slug: "old", folder: "aux-2" };
    const { session, rule } = setUp({
      ...site,
      pages: { ...site.pages, [cakes.id]: cakes, [taken.id]: taken },
      pageOrder: [...site.pageOrder, cakes.id, taken.id],
    });

    expect(rule("deviceNames").textContent).toContain(
      "2 pages have a name Windows can't use as a file name",
    );
    const [first] = within(rule("deviceNames")).getAllByRole("button", { name: /^Fix: / });
    if (first === undefined) throw new Error("no Fix");
    fireEvent.click(first);

    const pages = session.history.document.getState().pages;
    expect([pages[ABOUT]?.folder, pages[cakes.id]?.folder, pages[taken.id]?.folder]).toEqual([
      "aux-3/shop",
      "aux-3",
      "aux-2",
    ]);
    recheck();
    expect(rule("deviceNames").dataset.status).toBe("pass");
  });

  it("checks and fixes by the session's own list of components (#2158)", async () => {
    // An element of the site's own that takes messages and writes the page's main heading.
    const enquiry = { type: EXTRA_ENQUIRY_TYPE, props: { id: "e", heading: "Book a table" } };
    const site = siteWith({ title: "", content: [enquiry] });
    // Webforge's own list doesn't know it: it collects nothing, and gives no heading.
    const builtIn = setUp(site);
    expect(builtIn.rule("privacyPage").textContent).not.toContain("but has no privacy page");
    expect(within(builtIn.rule("pageTitles")).queryByRole("button", { name: /^Fix: / })).toBeNull();
    cleanup();

    const { session, rule } = setUp(site, [], undefined, extraLibrary);
    expect(rule("privacyPage").textContent).toContain("but has no privacy page");
    await userEvent.click(within(rule("pageTitles")).getByRole("button", { name: /^Fix: / }));
    expect(session.history.document.getState().pages[ABOUT]?.title).toBe("Book a table");
  });

  it("gives a page without a title the text of its first heading", async () => {
    const heading = { type: "Heading", props: { id: "h", text: "Our story" } };
    const { session, rule } = setUp(siteWith({ title: "", content: [heading] }));
    expect(rule("pageTitles").textContent).toContain("Untitled page (about.html)");

    await userEvent.click(within(rule("pageTitles")).getByRole("button", { name: /^Fix: / }));

    expect(session.history.document.getState().pages[ABOUT]?.title).toBe("Our story");
  });

  it("jumps to an element on its page, and opens Site Settings at the web address", async () => {
    const gone = { kind: "page", pageId: "page-gone" };
    const site = siteWith({
      content: [{ type: "Button", props: { id: "b", label: "Go", link: gone } }],
    });
    const { session, rule, showSettings } = setUp({
      ...site,
      settings: { ...site.settings, address: {} },
    });

    await userEvent.click(
      within(rule("brokenLinks")).getByRole("button", { name: /^Show Button on “About”(,|$)/ }),
    );
    expect([session.ui.getState().pageId, session.ui.getState().nodeId]).toEqual([ABOUT, "b"]);

    await userEvent.click(within(rule("webAddress")).getByRole("button", { name: /^Fix: / }));
    expect(showSettings).toHaveBeenCalledWith("site", "address");
  });

  it("tips when the published site shows an earlier year, and its Fix opens Publish (F-CM-8)", async () => {
    const lastYear = new Date().getFullYear() - 1;
    const site = siteWith({
      content: [{ type: "Text", props: { id: "copyright", text: "<p>© {year} Rosa's</p>" } }],
    });
    const { rule, commands } = setUp(
      site,
      [],
      createStore<number | undefined>(() => lastYear),
    );
    expect(rule("outdatedYear").dataset.status).toBe("warn");
    expect(rule("outdatedYear").textContent).toContain(`Shows ${lastYear}`);

    await userEvent.click(within(rule("outdatedYear")).getByRole("button", { name: /^Fix: / }));
    expect(commands.run).toHaveBeenCalledWith(COMMAND_IDS.publish);
  });

  it("opens Site Settings at Forms for a form with no service; a Newsletter's address is its own (3.7)", async () => {
    const site = siteWith({
      content: [
        { type: "ContactForm", props: { id: "write" } },
        { type: "Newsletter", props: { id: "news" } },
      ],
    });
    const { rule, showSettings } = setUp(site);
    expect(rule("forms").textContent).toContain("2 forms have nowhere to send their messages");

    // Only the Contact form's line has a Fix: the Newsletter's is to select it.
    const [fix, ...others] = within(rule("forms")).getAllByRole("button", { name: /^Fix: / });
    expect(others).toEqual([]);
    if (fix === undefined) throw new Error("no Fix");
    await userEvent.click(fix);

    expect(showSettings).toHaveBeenCalledWith("site", "forms");
  });

  it("asks for a privacy page when a form collects details, and its Fix adds one (#855)", async () => {
    const site = siteWith({ content: [{ type: "ContactForm", props: { id: "write" } }] });
    const { rule, session, showPanel } = setUp(site);
    expect(rule("privacyPage").textContent).toContain("but has no privacy page");
    expect(rule("privacyPage").textContent).toContain("Pages");

    await userEvent.click(within(rule("privacyPage")).getByRole("button", { name: /^Fix: / }));

    const shown = session.history.document.getState().pages[session.ui.getState().pageId];
    expect(shown).toMatchObject({ title: "Privacy", settings: { privacy: true } });
    expect(session.history.entries().map((entry) => entry.label)).toEqual(["Added page “Privacy”"]);
    expect(showPanel).toHaveBeenCalledWith("site");
  });

  it("stops the export for a file from another website, shown in Settings' Custom Code (3.9)", async () => {
    const site = siteWith({ content: [] });
    const { rule, showSettings, commands } = setUp({
      ...site,
      code: { ...site.code, css: ".hero { background: url(https://img.example.com/hero.jpg); }" },
    });
    expect(rule("externalResources").textContent).toContain("https://img.example.com/hero.jpg");
    const show = () =>
      userEvent.click(
        within(rule("externalResources")).getByRole("button", {
          name: /^Show Custom Code › Stylesheet(,|$)/,
        }),
      );

    // In Advanced mode, the Stylesheet panel (6.8).
    await show();
    expect(commands.run).toHaveBeenLastCalledWith("site.stylesheet");
    expect(showSettings).not.toHaveBeenCalled();
    // In Simple mode, where the panel isn't, Settings' Custom Code.
    commands.run.mockImplementation(() => false);
    await show();
    expect(showSettings).toHaveBeenCalledWith("code", "code");
  });

  it("jumps to a shared section's element in a page's copy of it (F-ED-23)", async () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const site = siteWith({
      content: [{ type: SHARED_COPY_TYPE, props: { id: "copy", sharedSectionId: HOURS } }],
    });
    const { session, rule } = setUp({
      ...site,
      sharedSections: {
        [HOURS]: {
          id: HOURS,
          name: "Hours",
          section: {
            type: "Section",
            props: {
              id: "s",
              content: [{ type: "Text", props: { id: "t", text: "<p><u>Late</u></p>" } }],
            },
          },
        },
      },
    });

    await userEvent.click(
      within(rule("underlinedText")).getByRole("button", {
        name: /^Show Text in the shared section “Hours”(,|$)/,
      }),
    );

    expect(session.ui.getState().pageId).toBe(ABOUT);
    expect(session.ui.getState().nodeId).toContain("t");
  });

  describe("shown for one rule, as Publish's count asks (#2937)", () => {
    /** Each rule scrolled to, in a drawer of `height`. */
    const scrolled = (height: number) => {
      const rules: (string | undefined)[] = [];
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(height);
      vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (
        this: HTMLElement,
      ) {
        rules.push(this.dataset["rule"]);
      });
      return rules;
    };
    afterEach(() => {
      vi.restoreAllMocks();
    });
    const newer = testNode("NoSuchComponent", "later");

    it("scrolls to it once, and not when shown for itself", () => {
      const rules = scrolled(200);
      const { panels } = setUp(siteWith({ content: [newer] }));
      act(() => panels.show(SITE_CHECK_PANEL_ID));
      expect(rules).toEqual([]);
      act(() => panels.show(SITE_CHECK_PANEL_ID, "leftOut"));
      act(() => panels.show(SITE_CHECK_PANEL_ID));
      expect(rules).toEqual(["leftOut"]);
    });

    it("waits for the check that finds it, and no longer", () => {
      const { recheck } = driveRecheck();
      const rules = scrolled(200);
      const { panels, session } = setUp();
      const put = (label: string, content: NodeDoc[]) => {
        session.history.run(label, (site) => {
          const about = site.pages[ABOUT];
          if (about !== undefined) about.doc.content = content;
        });
        recheck();
      };
      act(() => panels.show(SITE_CHECK_PANEL_ID, "leftOut"));
      expect(rules).toEqual([]);
      put("Added item", [newer]);
      expect(rules).toEqual(["leftOut"]);

      put("Deleted item", []);
      act(() => panels.show(SITE_CHECK_PANEL_ID, "leftOut"));
      put("Added text", [testNode("Text", "t", { text: "<p>Hi</p>" })]);
      put("Added item", [newer]);
      expect(rules).toEqual(["leftOut"]);
    });
  });

  it("ignores a finding for the site, and brings it back", async () => {
    const underlined = { type: "Text", props: { id: "t", text: "<p><u>Late</u></p>" } };
    const { rule, saveIgnored, ignoredNow } = setUp(siteWith({ content: [underlined] }));

    await userEvent.click(within(rule("underlinedText")).getByRole("button", { name: /^Ignore/ }));

    expect(saveIgnored).toHaveBeenLastCalledWith([`underlinedText:${ABOUT}/t`]);
    // Publish counts without it too (#2937).
    expect([...ignoredNow.getState()]).toEqual([`underlinedText:${ABOUT}/t`]);
    expect(rule("underlinedText").dataset.status).toBe("pass");
    await userEvent.click(screen.getByRole("button", { name: "Show 1 ignored item again" }));
    expect(saveIgnored).toHaveBeenLastCalledWith([]);
    expect(ignoredNow.getState().size).toBe(0);
    expect(rule("underlinedText").dataset.status).toBe("warn");
  });

  it("starts from what was ignored before, and checks the site again as it changes", () => {
    const { recheck } = driveRecheck();
    const underlined = { type: "Text", props: { id: "t", text: "<p><u>Late</u></p>" } };
    const { session, rule } = setUp(siteWith({ content: [underlined] }), [
      `underlinedText:${ABOUT}/t`,
    ]);
    expect(rule("underlinedText").dataset.status).toBe("pass");

    act(() => {
      session.edit("props", "Renamed", (draft) => {
        const about = draft.pages[ABOUT];
        if (about !== undefined) about.slug = "nul";
      });
    });

    recheck();
    expect(rule("deviceNames").dataset.status).toBe("fail");
  });

  it("lists Being found after the levels, each rule with its level (3.17)", () => {
    const { rule } = setUp();

    const found = screen.getByRole("region", { name: "Being found" });
    expect(
      within(found).getByText("What helps people find your site with a search engine."),
    ).toBeDefined();
    expect(found.contains(rule("pageDescriptions"))).toBe(true);
    expect(within(rule("pageDescriptions")).getByText("Should fix")).toBeDefined();
    expect(within(rule("mainHeading")).getByText("Tip")).toBeDefined();
    // Not under the levels as well: each rule once, in Being found.
    expect(document.querySelectorAll('[data-rule="mainHeading"]')).toHaveLength(1);
    expect(found.contains(rule("mainHeading"))).toBe(true);
  });

  it("opens Page Settings on a page without a description (3.17)", async () => {
    const { session, pageSettings, rule } = setUp();

    const line = within(rule("pageDescriptions")).getByRole("button", { name: /^Show About(,|$)/ });
    const finding = line.closest("li");
    if (finding === null) throw new Error("no finding");
    await userEvent.click(within(finding).getByRole("button", { name: /^Fix: / }));

    expect(session.ui.getState().pageId).toBe(ABOUT);
    // On Search engines, where the description is (#1443).
    expect(pageSettings.show).toHaveBeenCalledWith("search");
  });

  it("opens Site Settings at Contact for a missing business detail (3.17)", async () => {
    const site = siteWith();
    const { rule, showSettings } = setUp({
      ...site,
      settings: {
        ...site.settings,
        general: { ...site.settings.general, businessType: "food" },
        contact: { ...site.settings.contact, phone: undefined },
      },
    });

    await userEvent.click(
      within(rule("businessDetails")).getByRole("button", {
        name: /^Show Site Settings › Phone number(,|$)/,
      }),
    );
    expect(showSettings).toHaveBeenCalledWith("site", "contact");
  });

  it("opens a guide's page, and keeps a one-time tip done once marked Done (3.17)", async () => {
    const { rule, openGuide, saveIgnored } = setUp();

    await userEvent.click(
      within(rule("businessProfile")).getByRole("button", { name: "Open Google Business Profile" }),
    );
    expect(openGuide).toHaveBeenCalledWith("businessProfile");

    await userEvent.click(
      within(rule("businessProfile")).getByRole("button", {
        name: "Done: Open Google Business Profile",
      }),
    );
    expect(saveIgnored).toHaveBeenLastCalledWith(["businessProfile:businessProfile"]);
    expect(document.querySelector('[data-rule="businessProfile"]')).toBeNull();
    // Done isn't ignoring: nothing to bring back.
    expect(screen.queryByRole("button", { name: /ignored/ })).toBeNull();

    // Bringing back what was ignored leaves it done.
    await userEvent.click(
      within(rule("pageDescriptions")).getByRole("button", { name: /^Ignore: About(,|$)/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Show 1 ignored item again" }));
    expect(saveIgnored).toHaveBeenLastCalledWith(["businessProfile:businessProfile"]);
    expect(document.querySelector('[data-rule="businessProfile"]')).toBeNull();
  });

  it("opens the Theme panel at the colour to change for a colour pair", async () => {
    const site = siteWith();
    const { rule, showPanel } = setUp({
      ...site,
      theme: {
        ...site.theme,
        colors: { ...site.theme.colors, "base-content": { l: 0.95, c: 0, h: 0 } },
      },
    });

    const [first] = within(rule("contrast")).getAllByRole("button", {
      name: /^Show Text is hard to read on/,
    });
    if (first === undefined) throw new Error("no contrast finding");
    await userEvent.click(first);

    expect(showPanel).toHaveBeenCalledWith("theme", "color.base-content");
  });
});

describe("Page size on a phone (#2286)", () => {
  /** About, 2 MB of which 1.9 is its picture; the home page, small. */
  const weight = (path: string, total: number): SiteWeights["pages"][number] => {
    const largest = { kind: "picture", bytes: total - 100_000, mediaId: "photo" } as const;
    return {
      path,
      title: path,
      total,
      later: 0,
      largest,
      firstView: { bytes: 100_000, largest: { kind: "html", bytes: 60_000 } },
      fonts: [],
    };
  };
  const SIZES: SiteWeights = {
    pages: [weight("index", 200_000), weight("about", 2_000_000)],
    leftOut: { untrusted: false, other: false },
  };
  const AT = "2027-01-01T15:04:00.000Z";
  const PHOTO = testNode("Image", "shopfront", { image: { mediaId: "photo", alt: "Our shop" } });

  function withSizes(ignored: readonly string[] = [], site = siteWith({ content: [PHOTO] })) {
    const { recheck } = driveRecheck();
    const measured = createStore<MeasuredSite | undefined>()(() => undefined);
    const run = vi.fn(async () => undefined);
    const panel = setUp(site, ignored, undefined, siteLibrary, pageSizesForTest({ measured, run }));
    const weigh = (sizes = SIZES) =>
      act(async () =>
        measured.setState(
          { sizes, site: panel.session.history.document.getState(), codeLeftOut: [], at: AT },
          true,
        ),
      );
    const section = () => within(screen.getByRole("region", { name: "Page size on a phone" }));
    return { ...panel, recheck, run, weigh, section };
  }

  it("offers the check before there has been one, and runs it", () => {
    const { section, run } = withSizes();
    expect(section().getByText(/See how much a phone downloads/)).toBeTruthy();
    fireEvent.click(section().getByRole("button", { name: "Check Page Sizes" }));
    expect(run).toHaveBeenCalledOnce();
  });

  it("lists a heavy page, counted in none of what's to fix, and its Fix selects its image", async () => {
    const { section, weigh, session, rule } = withSizes();
    const summary = () => screen.getAllByText(/to fix|No problems|tip/i)[0]?.textContent;
    const before = summary();
    await weigh();
    expect(rule("pageWeight").textContent).toContain("2 MB. The largest part is an image, 1.9 MB");
    expect(summary()).toBe(before);
    fireEvent.click(section().getByRole("button", { name: /^Fix/ }));
    expect(session.ui.getState()).toMatchObject({ pageId: ABOUT, nodeId: "shopfront" });
  });

  it("says every page is a reasonable size, or that the site has changed since", async () => {
    const { section, weigh, session, recheck } = withSizes();
    await weigh({ ...SIZES, pages: [weight("about", 200_000)] });
    expect(section().getByText("Every page is a reasonable size for a phone.")).toBeTruthy();
    act(() =>
      session.edit("props", "Edited the title", (draft) => {
        const about = draft.pages[ABOUT];
        if (about !== undefined) about.title = "Our story";
      }),
    );
    recheck();
    expect(section().getByText(/^Your site has changed since/)).toBeTruthy();
  });

  it("shows nothing of a page that has gone, until it's back", async () => {
    const { section, weigh, session, recheck } = withSizes();
    await weigh();
    act(() =>
      session.edit("props", "Deleted About", (draft) => {
        delete draft.pages[ABOUT];
        draft.pageOrder = draft.pageOrder.filter((id) => id !== ABOUT);
      }),
    );
    recheck();
    expect(section().queryByRole("listitem")).toBeNull();
    act(() => void session.history.undo());
    recheck();
    expect(section().getAllByRole("listitem").length).toBeGreaterThan(0);
  });

  it("keeps a finding ignored for the site, and brings it back", async () => {
    const { section, weigh, saveIgnored } = withSizes();
    await weigh();
    fireEvent.click(section().getByRole("button", { name: /^Ignore/ }));
    expect(saveIgnored).toHaveBeenCalledWith([`pageWeight:${ABOUT}`]);
    expect(section().queryByRole("listitem")).toBeNull();
    // The page is as large as it was.
    expect(section().queryByText(/Every page is a reasonable size/)).toBeNull();
    expect(section().getByText("You've ignored the tips this found.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /ignored/i }));
    expect(section().getAllByRole("listitem").length).toBeGreaterThan(0);
  });

  it("opens the Theme panel at the font to change for heavy fonts, with no Fix", async () => {
    const { section, weigh, session, showPanel } = withSizes();
    const { body } = session.history.document.getState().theme.fonts;
    const fonts = [{ family: body.family, bytes: 500_000 }];
    await weigh({ ...SIZES, pages: [{ ...weight("index", 600_000), fonts }] });
    expect(section().queryByRole("button", { name: /^Fix/ })).toBeNull();
    fireEvent.click(section().getByRole("button", { name: /^Show / }));
    expect(showPanel).toHaveBeenCalledWith("theme", themeFieldOf("fonts.body"));
  });

  it("says when they were last checked, once they have been", async () => {
    const { section, weigh } = withSizes();
    expect(section().queryByText(/^Last checked/)).toBeNull();
    await weigh();
    expect(section().getByText(`Last checked: ${dateTime(AT)}`)).toBeTruthy();
  });

  it("says what wasn't measured", async () => {
    const { section, weigh } = withSizes();
    await weigh({ ...SIZES, leftOut: { untrusted: true, other: false } });
    expect(section().getByText(/^Some items weren't measured/)).toBeTruthy();
  });
});

describe("Site Check's title-bar button (#1009)", () => {
  it("is a command that opens the panel, saying what the check found, gone with the panel", () => {
    const { recheck } = driveRecheck();
    const session = sessionWith(siteWith());
    const panels = createPanelRegistry();
    const showPanel = vi.spyOn(panels, "show");
    const titleBar = createCommandRegistry();
    const remove = registerSiteCheckPanel(panels, {
      pageSizes: pageSizesForTest(),
      session,
      drawings: ownDrawingsForTest(session),
      settings: createSettingsRegistry(),
      commands: { run: vi.fn(() => true) },
      titleBar,
      pageSettings: { show: vi.fn() },
      itemToShow: { setState: () => undefined },
      openGuide: vi.fn(),
      ignored: createStore<ReadonlySet<string>>(() => new Set()),
      saveIgnored: vi.fn(),
    });

    const status = () => titleBar.get(COMMAND_IDS.siteCheck)?.status;
    const before = status();
    expect(before).toMatch(/to fix|tips?$|^No problems$/);
    titleBar.run(COMMAND_IDS.siteCheck);
    expect(showPanel).toHaveBeenCalledWith(SITE_CHECK_PANEL_ID);

    // A page named as Windows names a device, which it can't save: one more to fix.
    session.edit("props", "Renamed", (draft) => {
      const about = draft.pages[ABOUT];
      if (about !== undefined) about.slug = "nul";
    });
    recheck();
    expect(status()).not.toBe(before);
    expect(status()).toMatch(/^\d+ to fix/);

    remove();
    expect(titleBar.get(COMMAND_IDS.siteCheck)).toBeUndefined();
  });

  it("keeps the reports' count of what to fix as the title bar counts it, until removed (#1171)", () => {
    const { recheck } = driveRecheck();
    const session = sessionWith(siteWith());
    const titleBar = createCommandRegistry();
    const toFix = createStore<number>(() => -1);
    const remove = registerSiteCheckPanel(createPanelRegistry(), {
      pageSizes: pageSizesForTest(),
      session,
      drawings: ownDrawingsForTest(session),
      settings: createSettingsRegistry(),
      commands: { run: vi.fn(() => true) },
      titleBar,
      pageSettings: { show: vi.fn() },
      itemToShow: { setState: () => undefined },
      openGuide: vi.fn(),
      ignored: createStore<ReadonlySet<string>>(() => new Set()),
      saveIgnored: vi.fn(),
      toFix,
    });
    const counted = () => titleBar.get(COMMAND_IDS.siteCheck)?.status?.match(/^(\d+) to fix/)?.[1];
    const before = toFix.getState();
    expect(String(before)).toBe(counted() ?? "0");

    session.edit("props", "Renamed", (draft) => {
      const about = draft.pages[ABOUT];
      if (about !== undefined) about.slug = "nul";
    });
    recheck();
    expect(toFix.getState()).toBe(before + 1);
    expect(String(toFix.getState())).toBe(counted());

    remove();
    session.edit("props", "Renamed back", (draft) => {
      const about = draft.pages[ABOUT];
      if (about !== undefined) about.slug = "about";
    });
    recheck();
    expect(toFix.getState()).toBe(before + 1);
  });
});
