import { DEFAULT_THEME, type SharedSectionId, type SiteDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { createSiteFacts, pageAnchors, themeVariables, variablesIn } from "./site-names.js";

/** An idle window a test drives: each call of `next` is an idle period with no time to spare. */
function idleByHand() {
  const waiting: (() => void)[] = [];
  return {
    idle: (work: () => void) => void waiting.push(work),
    waiting,
    next: () => waiting.shift()?.(),
    all: () => {
      for (let work = waiting.shift(); work !== undefined; work = waiting.shift()) work();
    },
  };
}

/** The facts of `site` once every page has been read. */
function factsOf(
  site: SiteDoc,
  catalogue: Parameters<ReturnType<typeof createSiteFacts>["read"]>[0],
) {
  const { idle, all } = idleByHand();
  const facts = createSiteFacts(sessionWith(site), idle);
  facts.read(catalogue);
  all();
  return facts.read(catalogue);
}

describe("createSiteFacts (6.8)", () => {
  it("offers every anchor a link can go to: the pages', shared copies' and the Footer's", () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const site: SiteDoc = structuredClone(starterSite());
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    site.sharedSections[HOURS] = {
      id: HOURS,
      name: "Hours",
      section: {
        type: "Section",
        props: { id: "s", advanced: { anchorId: "hours" }, content: [] },
      },
    };
    home.doc.content.push(
      { type: "SharedSectionCopy", props: { id: "c1", sharedSectionId: HOURS } },
      { type: "SharedSectionCopy", props: { id: "c2", sharedSectionId: HOURS, anchorSuffix: "2" } },
    );
    site.layout.footer.push({
      type: "Text",
      props: { id: "small-print", text: "<p>Small print</p>", advanced: { anchorId: "legal" } },
    });

    const { names } = factsOf(site, undefined);

    expect(names.ids).toEqual(expect.arrayContaining(["hours", "hours-2", "legal"]));
  });

  it("offers Tailwind's variables after the theme's, and plain class names only", () => {
    const site = starterSite();

    const { names } = factsOf(site, {
      classes: ["md:flex", "[&_a]:underline", "shadow-lg"],
      variables: ["--text-xl", "--color-primary"],
    });

    expect(names.variables).toContain("--text-xl");
    expect(names.variables.filter((name) => name === "--color-primary")).toHaveLength(1);
    expect(names.variables.indexOf("--color-primary")).toBeLessThan(
      names.variables.indexOf("--text-xl"),
    );
    expect(names.classes).toContain("shadow-lg");
    expect(names.classes).not.toContain("md:flex");
    expect(names.classes).not.toContain("[&_a]:underline");
  });

  it("reads the pages while the window is idle, and says when it has them all (#1223)", () => {
    const site: SiteDoc = structuredClone(starterSite());
    const { idle, next, all, waiting } = idleByHand();
    const session = sessionWith(site);
    const facts = createSiteFacts(session, idle);
    const then = vi.fn();
    const stop = facts.subscribe(then);

    // Nothing is drawn for the one who asks: what's there so far, and no word on what's unused.
    const first = facts.read(undefined);
    expect(first.used).toBeUndefined();
    expect(first.names.variables).toContain("--color-primary");
    expect(first.names.classes).not.toContain("site-heading");
    // Asked again meanwhile, it isn't read twice.
    facts.read(undefined);
    expect(waiting).toHaveLength(1);
    next();
    expect(then).not.toHaveBeenCalled();
    expect(facts.read(undefined).used).toBeUndefined();

    all();
    expect(then).toHaveBeenCalledOnce();
    const read = facts.read(undefined);
    expect(read.used?.classes.has("site-heading")).toBe(true);
    expect(read.names.classes).toContain("site-heading");
    // The same answer until the site changes.
    expect(facts.read(undefined)).toBe(read);

    // A page that changed: what was known goes on being suggested until it's read again.
    const { homePageId } = site;
    session.edit("props", "Edited Heading text", (draft) => {
      draft.pages[homePageId]?.doc.content.push({
        type: "Text",
        props: { id: "new", text: "<p>New</p>", advanced: { className: "brand-new" } },
      });
    });
    const changed = facts.read(undefined);
    expect(changed.used).toBeUndefined();
    expect(changed.names).toEqual(read.names);
    stop();
    all();
    expect(then).toHaveBeenCalledOnce();
    expect(facts.read(undefined).names.classes).toContain("brand-new");
  });

  it("offers the theme's variables and the catalogue's at once, while the pages are read again", () => {
    const { idle, all } = idleByHand();
    const session = sessionWith(starterSite());
    const facts = createSiteFacts(session, idle);
    facts.read(undefined);
    all();
    expect(facts.read(undefined).names.variables).not.toContain("--color-own-sky");

    session.edit("props", "Edited theme", (draft) => {
      draft.theme.ownColors = [{ id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } }];
      draft.theme.looks = { Heading: { lookGradientTo: "neutral" } };
    });
    const { names, used } = facts.read({ classes: [], variables: ["--text-xl"] });

    expect(used).toBeUndefined();
    expect(names.variables).toEqual(expect.arrayContaining(["--color-own-sky", "--text-xl"]));
    expect(names.classes).toContain("site-heading");
  });

  it("reads the pages when next asked, after one that couldn't be drawn", () => {
    const { idle, next, all, waiting } = idleByHand();
    const session = sessionWith(starterSite());
    const facts = createSiteFacts(session, idle);
    facts.read(undefined);
    const broken = vi.spyOn(session.history.document, "getState").mockImplementationOnce(() => {
      // A site whose pages throw as they're read.
      return new Proxy(starterSite(), {
        get: () => {
          throw new Error("Can't be drawn");
        },
      });
    });
    next();
    expect(waiting).toHaveLength(0);

    broken.mockRestore();
    facts.read(undefined);
    all();
    expect(facts.read(undefined).used?.classes.has("site-heading")).toBe(true);
  });
});

describe("pageAnchors (#1223)", () => {
  it("lists the page's own, its shared copies' and the Header's and Footer's, and no other page's", () => {
    const site = starterSite();
    const [home, other] = Object.values(site.pages);
    if (home === undefined) throw new Error("no page");
    const anchored = (id: string, anchor: string) =>
      testNode("Section", id, { advanced: { anchorId: anchor } });
    const sharedId = "shared" as SharedSectionId;
    site.sharedSections[sharedId] = {
      id: sharedId,
      name: "Times",
      section: anchored("s", "times"),
    };
    home.doc.content = [
      anchored("one", "hours"),
      testNode("SharedSectionCopy", "copy", { sharedSectionId: sharedId, anchorSuffix: "2" }),
    ];
    if (other !== undefined) other.doc.content = [anchored("two", "prices")];
    site.layout.footer = [anchored("foot", "find-us")];

    expect(pageAnchors(site, home.id)).toEqual(
      expect.arrayContaining(["find-us", "hours", "times-2"]),
    );
    expect(pageAnchors(site, home.id)).not.toContain("prices");
    expect(other).toBeDefined();
  });
});

describe("variablesIn", () => {
  it("finds each variable the CSS defines once, and no part of another name", () => {
    const css = ":root{--a:1;--b-c :2;--a:3}.card--big:hover{color:var(--d)}";

    expect(variablesIn(css)).toEqual(["--a", "--b-c"]);
  });

  // Each took the square of its length: 40 KB took 6 to 19 s (#3232). Read once, it's well under 1 s.
  it.each(["-", "--a"])("reads nothing but %s in one pass", (part) => {
    const started = Date.now();

    expect(variablesIn(part.repeat(200_000 / part.length))).toEqual([]);
    expect(Date.now() - started).toBeLessThan(30_000);
  });
});

describe("themeVariables", () => {
  it("lists the variables the theme's CSS defines", () => {
    const variables = themeVariables(DEFAULT_THEME);

    expect(variables).toContain("--color-primary");
    expect(variables).toContain("--radius-box");
    expect(new Set(variables).size).toBe(variables.length);
  });
});
