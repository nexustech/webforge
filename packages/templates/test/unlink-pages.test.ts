import {
  DEFAULT_THEME,
  eachLink,
  elementAt,
  isExample,
  type LinkValue,
  type NodeDoc,
  type PageId,
  RICH_TEXT_PAGE_LINK,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
  siteDocSchema,
} from "@webforge/model";
import { checkSite } from "@webforge/site-check";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { readTemplate, readTemplates } from "../src/node.js";
import { mergeIntoHome } from "../src/one-page.js";
import { siteFromTemplate } from "../src/template.js";
import { LINKED_BUTTONS, unlinkPages } from "../src/unlink-pages.js";

// A page left out of a new site takes the buttons and links to it along (#3089), rather than leave
// them going to the top of the home page.

const templates = readTemplates();

/** A new site from template `id` without the pages `leaveOut`. */
function made(id: string, leaveOut: readonly string[], onePage = false): SiteDoc {
  const found = templates.find(({ template }) => template.id === id);
  if (found === undefined) throw new Error(`No template ${id}`);
  const { template, images } = found;
  return siteFromTemplate(template, images, {
    name: "Rosa's",
    theme: DEFAULT_THEME,
    pages: { leaveOut: [...leaveOut], recipes: [], onePage },
  });
}

type PlacedLink = {
  readonly on: string;
  readonly nodeId: string;
  readonly pageId: string;
  readonly anchor: string | undefined;
};

/** Every link in `site` to one of its pages, the menu's included. */
function pageLinks(site: SiteDoc): PlacedLink[] {
  const found: PlacedLink[] = [];
  eachLink(site, (on, nodeId, link) => {
    if (link.kind === "page") found.push({ on, nodeId, pageId: link.pageId, anchor: link.anchor });
  });
  return found;
}

/** The links Site Check finds broken in `site`, and its buttons with no link. */
const faults = (site: SiteDoc) =>
  checkSite({ site, catalogue: CATALOGUE }, "export").results.flatMap(({ rule, findings }) =>
    rule === "brokenLinks" || rule === "buttonLinks"
      ? findings.map(({ key }) => `${rule} ${key}`)
      : [],
  );

const home = (site: SiteDoc): NodeDoc[] => site.pages[site.homePageId]?.doc.content ?? [];
const typesOn = (site: SiteDoc) => home(site).map(({ type }) => type);
const propsOf = (site: SiteDoc, type: string) =>
  [...site.layout.header, ...home(site)].find((node) => node.type === type)?.props;

describe("a template without some of its pages (#3089)", () => {
  for (const { template } of templates) {
    const { site: own } = template;
    const pages = own.pageOrder.filter(
      (id) => id !== own.homePageId && own.pages[id]?.kind === "page",
    );
    const whole = made(template.id, []);
    const wholeFaults = faults(whole);
    it.each([...pages.map((id) => [id]), pages])(`${template.id} without %s`, (...without) => {
      const isOut = (id: string) => without.some((each) => each === id);

      // As separate pages, its links are the template's own, less those to or from a page left out.
      const separate = made(template.id, without);
      expect(siteDocSchema.parse(separate)).toEqual(separate);
      const all = pageLinks(whole);
      const kept = all.filter(({ on, pageId }) => !isOut(on) && !isOut(pageId));
      expect(pageLinks(separate)).toEqual(kept);
      expect(kept.length).toBeLessThan(all.length);
      expect(faults(separate)).toEqual(wholeFaults);

      // As one page, each link goes to a section, never only to the top of the home page.
      const onePage = made(template.id, without, true);
      expect(siteDocSchema.parse(onePage)).toEqual(onePage);
      const toTop = pageLinks(onePage).filter(
        ({ on, anchor }) => on !== "menu" && anchor === undefined,
      );
      expect(toTop).toEqual([]);
      expect(faults(onePage)).toEqual(wholeFaults);
    });
  }

  it("Café without its menu keeps the taste of it, with no button", () => {
    const site = made("cafe", ["cafe-menu"]);
    expect(typesOn(site)).toEqual(typesOn(made("cafe", [])));
    expect(propsOf(site, "Hero")).toMatchObject({ buttonLabel: "" });
    expect(propsOf(site, "Hero")).not.toHaveProperty("buttonLink");
    const taste = home(site).find(({ props }) => props.id === "taste");
    const inTaste = (taste?.props.content ?? []) as NodeDoc[];
    expect(inTaste.map(({ type }) => type)).toEqual(["Heading", "Columns"]);
  });

  it("Restaurant without Book a table keeps one button, and asks no one to book", () => {
    const site = made("restaurant", ["restaurant-book"]);
    const before = made("restaurant", []);
    expect(propsOf(site, "Hero")).toMatchObject({
      buttonLabel: "See the menu",
      buttonLink: { kind: "page", pageId: "restaurant-menu" },
      secondButtonLabel: "",
    });
    expect(propsOf(site, "Hero")).not.toHaveProperty("secondButtonLink");
    // Its words stay, for when the switch is on again.
    expect(propsOf(site, "Header")).toMatchObject({ button: false, buttonLabel: "Book a table" });
    expect(propsOf(site, "Header")).not.toHaveProperty("buttonLink");
    expect(typesOn(before)).toContain("CallToAction");
    expect(typesOn(site)).toEqual(typesOn(before).filter((type) => type !== "CallToAction"));
  });

  it("Repair without Book a repair makes its other button the main one, and keeps its prices", () => {
    const site = made("repair", ["repair-book"]);
    const pageOf = (doc: SiteDoc, id: string) => doc.pages[id as PageId]?.doc.content ?? [];
    expect(propsOf(site, "Hero")).toMatchObject({
      buttonLabel: "Repairs & prices",
      buttonLink: { kind: "page", pageId: "repair-prices" },
      secondButtonLabel: "",
    });
    expect(propsOf(site, "Hero")).not.toHaveProperty("secondButtonLink");
    const [pricing, faq] = pageOf(site, "repair-prices");
    const plans = (pricing?.props.items ?? []) as NodeDoc[];
    expect(plans.map(({ props }) => [props.price, props.buttonLabel, props.link])).toEqual([
      ["Get a quote", "", undefined],
      ["Get a quote", "", undefined],
      ["Get a quote", "", undefined],
    ]);
    expect(faq?.props).toMatchObject({ buttonLabel: "", buttonLine: "" });
    const before = pageOf(made("repair", []), "repair-prices")[1];
    expect(before?.props.buttonLine).not.toBe("");
    expect(faq?.props.items).toEqual(before?.props.items);
    expect(pageOf(site, "repair-fix").map(({ type }) => type)).not.toContain("CallToAction");
  });

  it("keeps a price marked as an example when its button goes", () => {
    const site = made("photographer", ["ge5fzHNPTYnWir82"]);
    const plan = elementAt(site, "SKDmn7x2HAgocDkQ", "plan-2");
    expect(plan?.props).toMatchObject({ buttonLabel: "", examples: { price: true } });
  });

  it("says nothing that needs a page left out, in the words that used to", () => {
    const words = templates.map(({ template }) => JSON.stringify(template.site)).join("\n");
    for (const old of ["from the portfolio", "Get in touch with the date", "Start here"]) {
      expect(words).not.toContain(old);
    }
  });
});

describe("LINKED_BUTTONS", () => {
  it("has each component with a button that links, and the lines round it, as the catalogue does", () => {
    const buttons: Record<string, unknown> = {};
    for (const [type, { fields }] of Object.entries(CATALOGUE)) {
      const pairs = Object.entries(fields).flatMap(([name, field]) =>
        field.kind === "link" && field.button !== undefined ? [[field.button, name]] : [],
      );
      if (pairs.length === 0) continue;
      const labels = pairs.map(([label]) => label);
      const about = Object.entries(fields).filter(
        ([name]) => /^button/.test(name) && !labels.includes(name),
      );
      buttons[type] = {
        buttons: pairs,
        line: about.find(([, field]) => field.kind === "text")?.[0],
        toggle: about.find(([, field]) => field.kind === "toggle")?.[0],
      };
    }
    const table = Object.entries(LINKED_BUTTONS).map(([type, { buttons: pairs, line, toggle }]) => [
      type,
      { buttons: pairs, line, toggle },
    ]);
    expect(Object.fromEntries(table)).toEqual(buttons);
  });
});

describe("unlinkPages, on what no template has", () => {
  const GONE = "gone" as PageId;
  const link = (anchor?: string): LinkValue => ({
    kind: "page",
    pageId: GONE,
    ...(anchor === undefined ? {} : { anchor }),
  });

  /** A Blank site whose home page is `content`, without the page `gone`, which it links to. */
  function site(content: NodeDoc[], change?: (site: SiteDoc) => void): SiteDoc {
    const doc = structuredClone(readTemplate("blank").template.site);
    const page = doc.pages[doc.homePageId];
    if (page === undefined) throw new Error("No home page");
    page.doc.content = content;
    change?.(doc);
    unlinkPages(doc, new Set([GONE]));
    expect(siteDocSchema.parse(doc)).toEqual(doc);
    return doc;
  }
  const node = (type: string, props: Record<string, unknown>): NodeDoc => ({
    type,
    props: { id: type.toLowerCase(), ...props },
  });
  const only = (type: string, props: Record<string, unknown>) =>
    home(site([node(type, props)]))[0]?.props;

  it("keeps a sentence's words, and its other links", () => {
    const other = '<a href="https://example.com">there</a>';
    const to = (anchor: string) => `<a href="${RICH_TEXT_PAGE_LINK}gone${anchor}" target="_blank">`;
    expect(
      only("Text", {
        text: `<p>See ${to("")}<strong>our</strong> menu</a>, ${to("#wine")}wine</a> or ${other}.</p>`,
      }),
    ).toMatchObject({ text: `<p>See <strong>our</strong> menu, wine or ${other}.</p>` });
  });

  it("keeps a picture, and takes a section's link as it does the page's", () => {
    expect(only("Image", { alt: "Bread", link: link("bread") })).toEqual({
      id: "image",
      alt: "Bread",
    });
  });

  it("keeps an item of a list, and the pages of a list that are there", () => {
    const { homePageId } = readTemplate("blank").template.site;
    expect(
      only("MenuLinks", { leaveOut: [GONE, homePageId], add: [GONE], items: [{ link: link() }] }),
    ).toEqual({ id: "menulinks", leaveOut: [homePageId], add: [], items: [{}] });
  });

  it("takes the note under a Hero's buttons with the last of them, not before", () => {
    const hero = {
      buttonLabel: "Book",
      buttonLink: link(),
      secondButtonLabel: "Call us",
      secondButtonLink: { kind: "phone", number: "0113 496 0000" },
      buttonNote: "We reply within a day.",
      examples: { buttonLabel: true, buttonNote: true },
    };
    expect(only("Hero", hero)).toEqual({
      id: "hero",
      buttonLabel: "Call us",
      buttonLink: hero.secondButtonLink,
      secondButtonLabel: "",
      buttonNote: hero.buttonNote,
      examples: { buttonNote: true },
    });
    expect(only("Hero", { ...hero, secondButtonLink: link() })).toEqual({
      id: "hero",
      buttonLabel: "",
      secondButtonLabel: "",
      buttonNote: "",
    });
  });

  it("moves the mark on a button's words with them", () => {
    const props = only("Hero", {
      buttonLabel: "Book",
      buttonLink: link(),
      secondButtonLabel: "Call us",
      secondButtonLink: { kind: "phone", number: "0113 496 0000" },
      examples: { secondButtonLabel: true },
    });
    expect(props?.examples).toEqual({ buttonLabel: true });
    expect(isExample(props ?? {}, "secondButtonLabel")).toBe(false);
  });

  it("takes a menu's buttons and links to it, in a dropdown too", () => {
    const item = (id: string, kind: "button" | "link", to: LinkValue) => ({
      id,
      kind,
      label: id,
      link: to,
      hidden: false,
    });
    const url: LinkValue = { kind: "url", href: "https://example.com" };
    const doc = site([], (each) => {
      each.menu = {
        follows: "custom",
        items: [
          item("book", "button", link()),
          item("shop", "link", url),
          {
            id: "more",
            kind: "group",
            label: "More",
            hidden: false,
            children: [item("wine", "link", link("wine")), item("news", "link", url)],
          },
        ],
      } as SiteDoc["menu"];
    });
    expect(
      doc.menu.items.map((each) => [
        each.id,
        each.kind === "group" ? each.children.map(({ id }) => id) : [],
      ]),
    ).toEqual([
      ["shop", []],
      ["more", ["news"]],
    ]);
  });

  it("takes the links to a section that went with its button, and on from there", () => {
    const { homePageId } = readTemplate("blank").template.site;
    const to = (anchor: string): LinkValue => ({ kind: "page", pageId: homePageId, anchor });
    const cta = (id: string, buttonLink: LinkValue, anchorId?: string) =>
      node("CallToAction", {
        id,
        buttonLabel: "Go",
        buttonLink,
        ...(anchorId === undefined ? {} : { advanced: { anchorId } }),
      });
    const doc = site(
      [
        node("Button", { label: "On", link: to("second") }),
        cta("two", to("first"), "second"),
        cta("one", link(), "first"),
        cta("never", to("nowhere"), "third"),
        cta("stays", to("third")),
      ],
      (each) => {
        each.menu.items.push({
          id: "section",
          kind: "section",
          label: "Second",
          hidden: false,
          link: to("second"),
        } as SiteDoc["menu"]["items"][number]);
      },
    );
    // A link that went nowhere before isn't this page's doing.
    expect(home(doc).map(({ props }) => props.id)).toEqual(["never", "stays"]);
    expect(doc.menu.items.map(({ id }) => id)).not.toContain("section");
  });

  it("takes a shared section that is only a button, and its copies", () => {
    const SHARED = "shared-book" as SharedSectionId;
    const doc = site(
      [{ type: SHARED_COPY_TYPE, props: { id: "copy", sharedSectionId: SHARED } }],
      (each) => {
        each.sharedSections = {
          [SHARED]: {
            id: SHARED,
            name: "Book",
            section: node("CallToAction", { buttonLabel: "Book", buttonLink: link() }),
          },
        };
      },
    );
    expect(home(doc)).toEqual([]);
    expect(doc.sharedSections).toEqual({});
  });

  it("takes the links to a page that leaves nothing on a one-page site's Home", () => {
    const doc = structuredClone(readTemplate("cafe").template.site);
    const menu = doc.pages["cafe-menu" as PageId];
    if (menu === undefined) throw new Error("Café has changed");
    menu.doc.content = [node("Hero", { title: "Our menu" })];
    mergeIntoHome(doc);
    expect(propsOf(doc, "Hero")).toMatchObject({ buttonLabel: "" });
    expect(pageLinks(doc).filter(({ on, anchor }) => on !== "menu" && !anchor)).toEqual([]);
    expect(doc.menu.items.map((item) => ("label" in item ? item.label : ""))).not.toContain(
      "Our menu",
    );
  });

  it("changes nothing without a page left out", () => {
    const doc = structuredClone(readTemplate("cafe").template.site);
    const before = structuredClone(doc);
    unlinkPages(doc, new Set());
    unlinkPages(doc, new Set(["another"]));
    expect(doc).toEqual(before);
  });
});
