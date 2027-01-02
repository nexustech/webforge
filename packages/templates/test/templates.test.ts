import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addedImage,
  DEFAULT_THEME,
  eachElement,
  escapeHtmlText,
  exampleFields,
  factDetailsIn,
  holdsMadeUp,
  isExample,
  type NodeDoc,
  OLDEST_SITE_FORMAT,
  type PageId,
  plainText,
  SITE_FORMAT_VERSION,
  type SiteDoc,
  sampleDetailsIn,
  siteDocSchema,
  siteFactKeys,
  type ThemeTokens,
} from "@webforge/model";
import { checkSite } from "@webforge/site-check";
import {
  isIconName,
  joinedHeaderOf,
  sectionOverlay,
  siteLibrary,
  walkNodes,
} from "@webforge/site-components";
import { CATALOGUE, onlyPricesMarked } from "@webforge/site-components/catalogue-data";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { overlayContrastIssue, THEME_PRESETS, themePreset } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { businessDetailsSchema } from "../src/business.js";
import {
  currentTemplateJson,
  readTemplate,
  readTemplates,
  TEMPLATES_DIR,
  upgradeTemplates,
} from "../src/node.js";
import type { PageChoices } from "../src/page-choices.js";
import { insertRecipePage, PAGE_RECIPES, recipesFor } from "../src/recipes.js";
import {
  BLANK_TEMPLATE_ID,
  imageManifestSchema,
  NEW_SITE_ANIMATIONS,
  siteFromTemplate,
  TEMPLATE_IDS,
  templateImageSchema,
  templateSchema,
} from "../src/template.js";
import { TEMPLATE_IMAGE_HASHES } from "../src/template-images.js";

const templates = readTemplates();

/** The width and height a JPEG or PNG says it has, from its header. */
function dimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  // JPEG: walk the segments to the frame header (SOF0–SOF15, not DHT, JPG or DAC).
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes[at + 1] ?? 0;
    const length = view.getUint16(at + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    }
    at += 2 + length;
  }
  throw new Error("No frame header");
}

describe("the templates' pictures, by hash (4.12b, AIB-7)", () => {
  it("are every shipped template's, as its images.json lists them", () => {
    const hashes = templates.flatMap(({ images }) => images.map((image) => image.hash));
    expect(new Set(hashes)).toEqual(TEMPLATE_IMAGE_HASHES);
    expect(TEMPLATE_IMAGE_HASHES.size).toBeGreaterThan(0);
  });
});

describe("the shipped templates (2.14a)", () => {
  it("are every listed template, each passing its schemas", () => {
    expect(templates.map((folder) => folder.template.id)).toEqual([...TEMPLATE_IDS]);
  });

  it("list every image they have, as the files are: hash, type and size (S5)", () => {
    for (const { template, images, imagesDir } of templates) {
      // Blank has no photos, so no images/ folder (git keeps no empty folder).
      const files = existsSync(imagesDir) ? readdirSync(imagesDir) : [];
      expect(files.toSorted(), template.id).toEqual(images.map((image) => image.file).toSorted());
      for (const image of images) {
        const bytes = new Uint8Array(readFileSync(join(imagesDir, image.file)));
        expect(createHash("sha256").update(bytes).digest("hex"), image.file).toBe(image.hash);
        // Used as it is: New Site converts none, and fails on one that would be (#2861).
        expect(addedImage(bytes)?.status, image.file).toBe("as-is");
        expect(dimensions(bytes), image.file).toEqual({ width: image.width, height: image.height });
        expect(image.mimeType, image.file).toBe(
          image.file.endsWith(".png") ? "image/png" : "image/jpeg",
        );
      }
    }
  });

  it("use only components the catalogue has, and images their manifest lists", () => {
    for (const { template, images } of templates) {
      const { site } = template;
      const ids = new Set(images.map((image) => image.mediaId));
      const nodes = [
        ...Object.values(site.pages).flatMap((page) => page.doc.content),
        ...site.layout.header,
        ...site.layout.footer,
      ];
      // Throws for a component the catalogue doesn't have.
      walkNodes(nodes, siteLibrary, (node) => {
        for (const value of Object.values(node.props)) {
          const mediaId = (value as { readonly mediaId?: unknown } | null)?.mediaId;
          if (typeof mediaId === "string")
            expect(ids, `${template.id} ${node.type}`).toContain(mediaId);
        }
      });
    }
  });

  it("open in the current format, whatever format they were written in", () => {
    for (const { template } of templates) {
      expect(template.site.formatVersion, template.id).toBe(SITE_FORMAT_VERSION);
    }
  });

  it("migrate a site of the floor's format as a site file is, and refuse an older or newer one", () => {
    const raw = JSON.parse(readFileSync(join(TEMPLATES_DIR, "blank", "template.json"), "utf8")) as {
      site: Record<string, unknown>;
    };
    // The floor's format, which only lacks the theme's Animations: read and brought up to date.
    const older = templateSchema.parse({
      ...raw,
      site: { ...raw.site, formatVersion: OLDEST_SITE_FORMAT },
    });

    expect(older.site.formatVersion).toBe(SITE_FORMAT_VERSION);
    // A format before the floor is refused (5.53), as a site file's is.
    expect(
      templateSchema.safeParse({
        ...raw,
        site: { ...raw.site, formatVersion: OLDEST_SITE_FORMAT - 1 },
      }).success,
    ).toBe(false);
    expect(
      templateSchema.safeParse({ ...raw, site: { ...raw.site, formatVersion: 99 } }).success,
    ).toBe(false);
    expect(templateSchema.safeParse({ ...raw, site: "not a site" }).success).toBe(false);
  });

  it("each have a thumbnail of their home page at desktop width (2.14b)", () => {
    for (const { template, thumbnail } of templates) {
      expect(existsSync(thumbnail), `${template.id}: run pnpm template-thumbnails`).toBe(true);
      expect(dimensions(new Uint8Array(readFileSync(thumbnail))), template.id).toEqual({
        width: 1280,
        height: 800,
      });
    }
  });

  it("offer at least one example for Try an example (PG-3)", () => {
    expect(templates.some(({ template }) => template.example)).toBe(true);
  });

  it("have a business type, all but Blank (2.15c)", () => {
    for (const { template } of templates) {
      expect(template.category === null, template.id).toBe(template.id === BLANK_TEMPLATE_ID);
    }
    const [{ template }] = templates as [(typeof templates)[number]];
    expect(templateSchema.safeParse({ ...template, category: null }).success).toBe(false);
    expect(
      templateSchema.safeParse({ ...template, id: BLANK_TEMPLATE_ID, category: "food" }).success,
    ).toBe(false);
  });

  it("have generated placeholders until their real photos are chosen (Q6, refined 26 Oct 2026)", () => {
    for (const { images } of templates) {
      for (const image of images) {
        if (image.source.startsWith("http")) continue;
        expect(image.source, image.file).toMatch(/^Generated for Webforge/);
        expect(image.licence, image.file).toBe("CC0-1.0");
      }
    }
  });
});

/** Every element of a template's site: its pages', Header's and Footer's. */
function elementsOf(site: SiteDoc): NodeDoc[] {
  const found: NodeDoc[] = [];
  eachElement(site, (node) => {
    found.push(node);
  });
  return found;
}

/** A text mark in rich text (2.25): an underline, a highlight or a theme colour. */
const TEXT_MARK = /<u>|<span class="(bg-secondary\/30|text-(primary|secondary|base-content))">/;

describe("the templates' styling (2.29, ST-8)", () => {
  it("each use the Appearance group, a hover effect, a text mark or a section background", () => {
    for (const { template } of templates) {
      const styled = elementsOf(template.site).filter(({ props }) =>
        Object.entries(props).some(
          ([name, value]) =>
            (name.startsWith("look") && value !== "default") ||
            (name === "hover" && value !== "none") ||
            name === "backgroundImage" ||
            (typeof value === "string" && TEXT_MARK.test(value)),
        ),
      );
      expect(styled.length, template.id).toBeGreaterThan(0);
    }
  });

  it("keep text readable over every section's background image, whatever the photo (2.26)", () => {
    for (const { template } of templates) {
      for (const { type, props } of elementsOf(template.site)) {
        const overlay = sectionOverlay(props);
        if (overlay === null) continue;
        // A banner draws its text in the Neutral colours: the check below assumes the overlay's.
        if (type === "CallToAction" && props.variant === "banner") {
          expect(overlay.color, `${template.id} ${type}`).toBe("neutral");
        }
        expect(overlayContrastIssue(template.site.theme, overlay), `${template.id} ${type}`).toBe(
          null,
        );
      }
    }
  });

  it("leave Site Check nothing to say about their colours, underlines or images (3.6)", () => {
    for (const { template, images } of templates) {
      // As a site made from it has it: its images in Media.
      const site = siteFromTemplate(template, images, {
        name: template.site.settings.general.name,
        theme: template.site.theme,
      });
      const report = checkSite({ site, catalogue: CATALOGUE }, "export");
      for (const rule of ["contrast", "underlinedText", "altText", "missingImages"]) {
        const result = report.results.find((each) => each.rule === rule);
        expect(result?.findings, `${template.id} ${rule}`).toEqual([]);
      }
    }
  });

  /** What Site Check's contrast rule finds in a site made from `source` in `theme`. */
  const contrastFindings = (
    { template, images }: (typeof templates)[number],
    theme: ThemeTokens,
  ) => {
    const site = siteFromTemplate(template, images, { name: "Rosa's", theme });
    const { results } = checkSite({ site, catalogue: CATALOGUE }, "export");
    return results.find(({ rule }) => rule === "contrast")?.findings;
  };

  it("keep backgrounds of a template's own readable in every built-in theme, as New Site offers them all (#1556)", () => {
    // Launch has none, but its plans and sign-up sit on reversed colours (#1634).
    const own = templates.filter(
      ({ template }) =>
        template.id === "launch" ||
        elementsOf(template.site).some(
          ({ props }) => props.lookGradientTo !== undefined || props.lookBackground !== undefined,
        ),
    );
    // Repair's gradient is there to be read on, not left out.
    expect(own.map(({ template }) => template.id)).toContain("repair");
    for (const source of own) {
      for (const theme of THEME_PRESETS) {
        const name = `${source.template.id} in ${theme.preset}`;
        expect(contrastFindings(source, theme), name).toEqual([]);
      }
    }
  });

  it("start a Blank site with no colours to warn about, in Light and in Dark (#2879)", () => {
    const blank = readTemplate(BLANK_TEMPLATE_ID);
    for (const name of ["light", "dark"]) {
      const theme = themePreset(name);
      if (theme === undefined) throw new Error(`no ${name} theme`);
      expect(contrastFindings(blank, theme), name).toEqual([]);
    }
  });
});

describe("the Café template's Home (#1558)", () => {
  const { template, images } = readTemplate("cafe");
  const sections = (site: SiteDoc) => site.pages[site.homePageId]?.doc.content ?? [];
  const withPages = (pages?: PageChoices) =>
    siteFromTemplate(template, images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      ...(pages === undefined ? {} : { pages }),
    });

  it.each<[string, PageChoices | undefined]>([
    ["as it is", undefined],
    [
      "with every other page left out",
      {
        leaveOut: ["cafe-menu", "cafe-about", "cafe-visit"] as PageId[],
        recipes: [],
        onePage: false,
      },
    ],
    ["as one page", { leaveOut: [], recipes: [], onePage: true }],
  ])("shows the hours and address where the Header's Find us button goes, %s", (_, pages) => {
    const site = withPages(pages);
    const header = site.layout.header.find((node) => node.type === "Header");
    expect(header?.props).toMatchObject({
      button: true,
      buttonLabel: "Find us",
      buttonLink: { kind: "page", pageId: site.homePageId, anchor: "find-us" },
    });
    // Once on Home, as one page too, where Visit us would show them again.
    const target = sections(site).filter((node) => node.type === "ContactDetails");
    expect(target).toHaveLength(1);
    expect(target[0]).toMatchObject({
      props: { advanced: { anchorId: "find-us" }, showHours: true, showContact: true },
    });
  });

  it("gives a taste of dishes the menu has, with no price of their own and a button to the menu", () => {
    const taste = sections(withPages()).find((node) => node.props.id === "taste");
    const inside: NodeDoc[] = [];
    walkNodes(taste === undefined ? [] : [taste], siteLibrary, (node) => inside.push(node));
    const names = inside.flatMap(({ type, props }) =>
      type === "Heading" && props.size === "small" ? [String(props.text)] : [],
    );
    expect(names).toHaveLength(3);
    const dishes = elementsOf(template.site).flatMap(({ type, props }) =>
      type === "MenuItem" ? [String(props.name)] : [],
    );
    expect(names.filter((name) => !dishes.includes(name))).toEqual([]);
    // A price here would be a second one to keep up to date.
    expect(JSON.stringify(taste)).not.toMatch(/[£€]|\$\d/);
    expect(inside.find((node) => node.type === "Button")?.props.link).toMatchObject({
      kind: "page",
      pageId: "cafe-menu",
    });
    // One under another on a phone, where three abreast squeezed each photo to a stamp.
    expect(inside.find((node) => node.type === "Columns")?.props.layout).toEqual({
      $responsive: { desktop: "equal", mobile: "stacked" },
    });
  });
});

describe("the Restaurant template (#1557)", () => {
  const { template } = readTemplate("restaurant");

  it("shows no prices, on its menu or anywhere else", () => {
    const dishes = elementsOf(template.site).filter(({ type }) => type === "MenuItem");
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.filter(({ props }) => (props.price ?? "") !== "")).toEqual([]);
    expect(JSON.stringify(template.site)).not.toMatch(/[£€]|\$\d/);
  });

  it("gives a taste of dishes its menu has", () => {
    const named = elementsOf(template.site);
    const taste = named.flatMap(({ type, props }) =>
      type === "Heading" && /^taste-.*-name$/.test(props.id) ? [String(props.text)] : [],
    );
    const dishes = named.flatMap(({ type, props }) =>
      type === "MenuItem" ? [String(props.name)] : [],
    );
    expect(taste).toHaveLength(3);
    expect(taste.filter((name) => !dishes.includes(name))).toEqual([]);
  });

  it("goes to Book a table from the Header's button, and keeps the page off the menu", () => {
    const { layout, menu, pages } = template.site;
    const header = layout.header.find((node) => node.type === "Header");
    expect(header?.props).toMatchObject({
      button: true,
      buttonLabel: "Book a table",
      buttonLink: { kind: "page", pageId: "restaurant-book" },
    });
    const inside: string[] = [];
    walkNodes(pages["restaurant-book" as PageId]?.doc.content ?? [], siteLibrary, ({ type }) =>
      inside.push(type),
    );
    expect(inside).toContain("Form");
    expect(menu.items.filter((item) => item.hidden).map((item) => item.id)).toEqual(["menu-book"]);
  });
});

describe("the Launch template (#1634)", () => {
  const { template, images } = readTemplate("launch");
  const made = (pages?: PageChoices) =>
    siteFromTemplate(template, images, {
      name: "Rosa's",
      theme: template.site.theme,
      business: {},
      ...(pages === undefined ? {} : { pages }),
    });
  const others = template.site.pageOrder.filter(
    (id) => id !== template.site.homePageId && template.site.pages[id]?.kind === "page",
  );

  it("is a new app or product, with nowhere to visit and nothing on the canvas asking where", () => {
    const { general, contact } = template.site.settings;
    expect(general).toMatchObject({ businessType: "services", businessKind: "Organization" });
    expect(contact).toEqual({ email: "hello@example.com", openingHours: [] });
    // What shows a detail from Site Settings shows a hint to add it while it's empty.
    const asking = elementsOf(made()).filter(
      ({ type, props }) =>
        CATALOGUE[type]?.showsBusiness !== undefined ||
        type === "ContactButtons" ||
        JSON.stringify(props.bindings ?? {}).includes('"contact.'),
    );
    expect(asking).toEqual([]);
  });

  it.each<[string, PageChoices | undefined]>([
    ["as it is", undefined],
    ["with every other page left out", { leaveOut: others, recipes: [] }],
    ["as one page", { leaveOut: [], recipes: [], onePage: true }],
  ])("sends every waiting-list button to the sign-up on Home, %s", (_, pages) => {
    const site = made(pages);
    const signUp = (site.pages[site.homePageId]?.doc.content ?? []).filter(
      ({ type }) => type === "Newsletter",
    );
    expect(signUp).toMatchObject([
      // No address of a list, so publishing waits for the owner's, and no consent line made up.
      { props: { action: "", consent: "", advanced: { anchorId: "waiting-list" } } },
    ]);
    const links = elementsOf(site).flatMap(({ type, props }) =>
      type !== "Newsletter" && props.buttonLabel === "Join the waiting list"
        ? [props.buttonLink ?? props.link]
        : [],
    );
    // The Header's and the Hero's, and the three plans' while there is a Pricing page.
    expect(links).toHaveLength(pages?.leaveOut.length ? 2 : 5);
    for (const link of links) {
      expect(link).toMatchObject({ pageId: site.homePageId, anchor: "waiting-list" });
    }
  });

  it("shows no logos of customers it can't have yet, and says its reviews are of an early version", () => {
    const elements = elementsOf(template.site);
    expect(elements.filter(({ type }) => type.startsWith("Logo"))).toEqual([]);
    const reviews = elements.filter(({ type }) => type === "Testimonial");
    expect(reviews).toHaveLength(3);
    for (const { props } of reviews) {
      expect(props.role).toMatch(/^Tried it early/);
      expect(props.quote).toMatch(/early|before it was finished/);
      expect(props.quote).not.toMatch(/\d/);
    }
  });

  it("marks what the sign-up promises, so the owner confirms it", () => {
    const signUp = elementsOf(template.site).find(({ type }) => type === "Newsletter");
    expect(exampleFields(signUp?.props ?? { id: "" })).toEqual(["text"]);
  });

  it("has a privacy page off the menu, in the Footer's small links", () => {
    const [privacy] = Object.values(template.site.pages).filter(
      ({ settings }) => settings.privacy === true,
    );
    const hidden = template.site.menu.items.filter(({ hidden }) => hidden);
    expect(hidden).toMatchObject([{ kind: "page", pageId: privacy?.id }]);
    const footer = template.site.layout.footer.find(({ type }) => type === "Footer");
    expect(footer?.props.links).toEqual([privacy?.id]);
  });
});

describe("the Repair template's words (#1556)", () => {
  const { pages } = readTemplate("repair").template.site;
  const page = (slug: string) => Object.values(pages).find((each) => each.slug === slug);
  const texts = (slug: string, type: string, prop: string) =>
    (page(slug)?.doc.content ?? []).flatMap((section) =>
      [section, ...((section.props.items ?? section.props.images ?? []) as NodeDoc[])]
        .filter((node) => node.type === type)
        .map(({ props }) => String(props[prop])),
    );

  it("show everything Home says it fixes on What we fix", () => {
    const fixes = texts("home", "Feature", "title").filter((title) => title !== "Something else?");
    expect(fixes).toEqual(["Phones", "Tablets", "Laptops", "Computers", "Consoles"]);
    const shown = texts("what-we-fix", "GalleryImage", "caption").join(", ");
    expect(fixes.filter((thing) => !shown.includes(thing))).toEqual([]);
  });

  it("call the prices page one thing in the menu, its heading and Home's button", () => {
    const prices = page("repairs-and-prices");
    expect(prices?.title).toBe("Repairs & prices");
    // The menu shows a page's title unless the page has a menu label of its own.
    expect(prices?.navLabel).toBeUndefined();
    expect(texts("repairs-and-prices", "Pricing", "title")).toEqual([prices?.title]);
    expect(texts("home", "Hero", "secondButtonLabel")).toEqual([prices?.title]);
  });
});

describe("every template's sample contact details (#1254)", () => {
  it("never reach Site Settings when skipped, and Site Check finds any left in a page", () => {
    for (const { template, images } of templates) {
      // Started with nothing given, as the quick start and an AI app's brief can.
      const site = siteFromTemplate(template, images, {
        name: "Rosa's",
        theme: template.site.theme,
        business: {},
      });
      const { contact } = site.settings;
      expect([contact.email, contact.phone, contact.address], template.id).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
      expect(contact.openingHours, template.id).toEqual([]);
      // Nor the note on them (#3062), which the quick start never asks for.
      expect(contact.openingHoursNote, template.id).toBeUndefined();

      // Every sample email or phone still written in the site has a finding, besides the rows for
      // what's marked as an example (below).
      const samples = sampleDetailsIn(
        JSON.stringify([site.pages, site.layout, site.sharedSections]),
      );
      const rows = examplesToCheck(site);
      expect(rows.filter(({ examples }) => examples === undefined).length, template.id).toBe(
        samples.length,
      );
    }
  });
});

/** What Site Check lists of `site` under *Examples to check*. */
const examplesToCheck = (site: SiteDoc) =>
  checkSite({ site, catalogue: CATALOGUE }, "export").results.find(
    ({ rule }) => rule === "sampleDetails",
  )?.findings ?? [];

/** The text fields of `node`'s own with a text in them, as people read it. */
const textsOf = (node: NodeDoc): [field: string, text: string][] =>
  Object.entries(CATALOGUE[node.type]?.fields ?? {}).flatMap(([field, { kind }]) => {
    const value = node.props[field];
    return (kind === "text" || kind === "richtext") && typeof value === "string"
      ? [[field, plainText(value)] as [string, string]].filter(([, text]) => text.trim() !== "")
      : [];
  });

/** The kinds of element whose every text is made up, with those texts: a review, a person, a figure. */
const MADE_UP: Readonly<Record<string, readonly string[]>> = {
  // What somebody is said to have said, and who: a testimonial's, and a Quote's (#1533).
  ...Object.fromEntries(
    Object.entries(CATALOGUE).flatMap(([type, { saidBy }]) =>
      // Not those that are in one layout only, a Carousel's slides: no template has one.
      saidBy === undefined || saidBy.when !== undefined ? [] : [[type, saidBy.fields]],
    ),
  ),
  TeamMember: ["name", "role", "text"],
  Stat: ["number"],
};

/** The fields of `node` that must be marked, as nobody's own business can be known to say them. */
const madeUpOf = (node: NodeDoc): string[] =>
  textsOf(node).flatMap(([field, text]) => {
    const isPrice = CATALOGUE[node.type]?.prices?.includes(field) === true && /\d/.test(text);
    const holdsPrice = factDetailsIn(text).some(({ kind }) => kind === "price");
    return MADE_UP[node.type]?.includes(field) === true || isPrice || holdsPrice ? [field] : [];
  });

/** Every site a person can start with or add to: each template's, with every suggested page. */
const everySite = templates.map(({ template, images }) => {
  const site = siteFromTemplate(template, images, {
    name: "Rosa's",
    theme: template.site.theme,
    business: {},
  });
  // As the quick start adds them, and Add Page: every site can add every type's.
  for (const recipe of PAGE_RECIPES)
    insertRecipePage(site, `recipe-${recipe.id}` as PageId, recipe);
  return { id: template.id, site };
});

describe("what every template and suggested page makes up (#3062, #3068)", () => {
  it("is marked as an example: each review, person, figure and price", () => {
    const seen = new Set<string>();
    for (const { id, site } of everySite) {
      eachElement(site, (node) => {
        // No made-up rating (#1532): a sample business can't have been given one.
        for (const name of CATALOGUE[node.type]?.ratings ?? []) {
          expect(["none", undefined], `${id}: ${name}`).toContain(node.props[name]);
        }
        const madeUp = madeUpOf(node);
        if (madeUp.length > 0) seen.add(node.type);
        expect(exampleFields(node.props), `${id}: ${node.props.id}`).toEqual(
          expect.arrayContaining(madeUp),
        );
      });
    }
    // It found each kind there is, so it can't pass on nothing.
    expect([...seen].sort()).toEqual([
      "BuyButton",
      "MenuItem",
      "PricingPlan",
      "Stat",
      "TableRow",
      "TeamMember",
      "Testimonial",
    ]);
    const trades = readTemplate("trades").template.site;
    const prices: unknown[] = [];
    eachElement(trades, ({ type, props }) => {
      if (type === "PricingPlan" && props.examples?.price === true) prices.push(props.price);
    });
    expect(prices).toEqual(["£160", "£550", "from £850"]);
  });

  it("is marked in Try an example's sites too, and in the page a suggested page adds", () => {
    const marksIn = (site: SiteDoc) => {
      let marks = 0;
      eachElement(site, ({ props }) => {
        marks += exampleFields(props).length;
      });
      return marks;
    };
    for (const { template, images } of templates) {
      const start = { name: template.site.settings.general.name, theme: template.site.theme };
      const example = siteFromTemplate(template, images, start);
      const own = siteFromTemplate(template, images, { ...start, business: {} });
      expect(marksIn(example), template.id).toBe(marksIn(own));
      expect(marksIn(own) > 0, template.id).toBe(template.id !== BLANK_TEMPLATE_ID);
    }
  });

  it("is all in Site Check's rows, a section's prices in one that names each", () => {
    for (const { id, site } of everySite) {
      const rows = examplesToCheck(site);
      // Each mark on a text is in one row, and no row clears another's.
      const cleared = rows.flatMap(({ place, examples }) =>
        (examples?.elements ?? []).flatMap(({ nodeId, marks }) =>
          marks.map((mark) => `${place.kind === "element" ? place.on : ""}/${nodeId}/${mark}`),
        ),
      );
      const marked: string[] = [];
      const priced = new Set<string>();
      eachElement(site, (node, on, ancestors) => {
        for (const field of exampleFields(node.props)) {
          marked.push(`${on}/${node.props.id}/${field}`);
        }
        const isPriced = onlyPricesMarked(
          node.type,
          CATALOGUE[node.type],
          node.props.examples,
          (field) => node.props[field],
          site.settings.general.language,
        );
        if (isPriced) priced.add(`${on}/${(ancestors[0] ?? node).props.id}`);
      });
      expect(cleared.sort(), id).toEqual(marked.sort());
      const priceRows = rows.filter(({ key }) => key.includes("/prices#"));
      expect(priceRows.length, id).toBe(priced.size);
      for (const { examples, values } of priceRows) {
        expect(examples?.more, id).toBeUndefined();
        expect(values?.exampleText, id).toBeTruthy();
      }
    }
  });
});

describe("what a new site gives before anyone has written on it (#3069)", () => {
  /** The amounts from 1 to 200 that `site` would vouch for. */
  const vouchedBy = (site: SiteDoc) => {
    const keys = siteFactKeys(site, CATALOGUE);
    // Asked as an app writes one: in a price field and in a sentence.
    const given = { has: (key: string) => keys.has(key), language: "en-GB" };
    const made = (text: string, price: boolean) => holdsMadeUp(text, price, given);
    return Array.from({ length: 200 }, (_, index) => index + 1).filter((amount) =>
      [
        made(`${amount}`, true),
        ...[`£${amount}`, `from £${amount}.00`, `£${amount} pm`, `${amount} kr`].flatMap((text) => [
          made(text, true),
          made(text, false),
        ]),
      ].includes(false),
    );
  };

  it("is no price: a template's counts and marked prices don't make one up for it", () => {
    for (const { id, site } of everySite) expect(vouchedBy(site), id).toEqual([]);
  });

  // American and British English read "pounds" differently (#3117).
  it.each(["en", "en-GB"])(
    "reads no price in ordinary words of a template's, in %s",
    (language) => {
      const SIGN = /[£$€¥]|\b(?:GBP|USD|EUR)\b/;
      const read = new Set<string>();
      for (const { site } of everySite) {
        eachElement(site, ({ props }) => {
          for (const value of Object.values(props)) {
            if (typeof value !== "string") continue;
            for (const { kind, text } of factDetailsIn(plainText(value), language)) {
              if (kind === "price" && !SIGN.test(text)) read.add(text);
            }
          }
        });
      }
      expect([...read]).toEqual([]);
    },
  );

  it("is a price once a text on it says so", () => {
    for (const { template, images } of templates) {
      const site = siteFromTemplate(template, images, {
        name: "Rosa's",
        theme: template.site.theme,
        business: {},
      });
      const text = { type: "Text", props: { id: "said", text: "<p>Late visits are £45</p>" } };
      site.pages[site.homePageId]?.doc.content.push({
        type: "Section",
        props: { id: "said-in", content: [text] },
      });
      expect(vouchedBy(site), template.id).toEqual([45]);
    }
  });
});

/** What a text may say though it looks like a name or a claim: each is neither, for its reason. */
const ALLOWED: readonly string[] = [
  // A tea, a language, a day and a month: no one's name, and nowhere.
  "Earl Grey",
  "plain English",
  "on Monday",
  "in August",
  // The editor's own Add panel, in Blank's instructions.
  "Add panel",
  // How long a treatment lasts, whoever gives it.
  "2 to 3 weeks",
  "4 to 6 weeks",
  "6 to 8 weeks",
  // Safety advice for any salon's patch test.
  "at least 48 hours before",
  // What a plan is, beside its price, which is marked.
  "four hours",
  "about two hours",
  // A way in without steps.
  "step-free",
];

/** Claims only the business can make: what someone could check, or a promise with terms. */
const CLAIMS =
  /\b(?:insured|registered|certified|certificates?|qualified|accredited|approved|licen[cs]ed|guaranteed?s?|warranty|awards?|free|refund(?:ed|s)?|in writing|written (?:quote|price)|tested|this week|same day|working days?|since \d{4}|(?:\d+|two|three|four|five|six|ten|twelve|fifteen|twenty|thirty)[ -](?:years?|months?|weeks?|days?|hours?|miles?))\b/i;

/** Words of `line` with a capital that don't start a sentence: most are names. */
const namesIn = (line: string): string[] =>
  line.split(/[.!?…]+["”’)]*\s+|·/).flatMap((sentence) =>
    [...sentence.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’&-]*/gu)]
      .map(([word]) => word)
      .slice(1)
      .filter((word) => /^\p{Lu}/u.test(word) && !/^I(?:['’]\p{L}+)?$/u.test(word)),
  );

/**
 * What `text`, plain or rich, says that only the business could: a claim, a name with a capital, or
 * one of `people`'s. A net for the commonest: a new template's words are still read in review.
 */
function claimsIn(text: string, people: readonly string[] = []): string[] {
  const lines = ALLOWED.reduce((left, allowed) => left.replaceAll(allowed, "it"), text)
    .split(/<\/(?:p|li|h\d)>|<br\s*\/?>/)
    .map(plainText);
  const words = lines.join("\n");
  const claim = CLAIMS.exec(words)?.[0];
  return [
    ...lines.flatMap(namesIn),
    ...people.filter((name) => new RegExp(`\\b${name}\\b`).test(words)),
    ...(claim === undefined ? [] : [claim]),
  ];
}

describe("every template's and suggested page's words that aren't marked (#3062)", () => {
  it("name no one and nowhere, and claim nothing only the business could", () => {
    const wrong: string[] = [];
    const look = (where: string, text: string, people: readonly string[] = []) => {
      const found = claimsIn(text, people);
      if (found.length > 0) wrong.push(`${where}: ${found.join(", ")} in “${text}”`);
    };
    for (const { template, images } of templates) {
      const { site } = template;
      const people: string[] = [];
      eachElement(site, ({ type, props }) => {
        if (type === "TeamMember") people.push(String(props.name));
      });
      // The sample's own name is replaced wherever it's written in full.
      const business = site.settings.general.name;
      const own = (text: string) =>
        text.replaceAll(business, "it").replaceAll(escapeHtmlText(business), "it");
      eachElement(site, (node) => {
        for (const [field] of textsOf(node)) {
          if (isExample(node.props, field)) continue;
          look(`${template.id}/${node.props.id}.${field}`, own(String(node.props[field])), people);
        }
      });
      for (const { alt, file } of images) look(`${template.id}/${file}`, own(alt), people);
      for (const page of Object.values(site.pages)) {
        look(`${template.id}/${page.slug}`, own(page.settings.description ?? ""), people);
      }
    }
    for (const { id, title, description, content } of PAGE_RECIPES) {
      look(id, title);
      look(id, description);
      walkNodes(content, siteLibrary, (each) => {
        for (const [field] of textsOf(each)) {
          if (!isExample(each.props, field)) look(`${id}/${field}`, String(each.props[field]));
        }
      });
    }
    expect(wrong).toEqual([]);
  });

  it("are looked at closely enough to find what the templates used to say", () => {
    expect(claimsIn("Registered and insured electricians in Leeds")).toEqual([
      "Leeds",
      "Registered",
    ]);
    expect(claimsIn("<p>Anywhere nearby: Wakefield included.</p>")).toEqual(["Wakefield"]);
    expect(claimsIn("<p>Dan started with one van.</p>", ["Dan"])).toEqual(["Dan"]);
    for (const claim of ["Get a free quote", "Usually within 20 miles", "We reply in two days"]) {
      expect(claimsIn(claim), claim).toHaveLength(1);
    }
    expect(claimsIn("<p>Tell us what’s wrong.</p><p>We’ll have a look.</p>")).toEqual([]);
  });
});

describe("every template's placeholders (#1557)", () => {
  // A form's "Your name" is also a new team member's starter text: Site Check took it for one.
  it.each(templates.filter(({ template }) => template.id !== "blank"))(
    "are none on a new site from $template.id",
    ({ template, images }) => {
      const site = siteFromTemplate(template, images, {
        name: "Rosa's",
        theme: template.site.theme,
        business: {},
      });
      const { results } = checkSite({ site, catalogue: CATALOGUE }, "export");
      const placeholders = results.find(({ rule }) => rule === "placeholders");
      expect(placeholders).toBeDefined();
      // A privacy page opens with a note to its owner, found on purpose until they delete it.
      const notes = Object.values(site.pages).flatMap(({ id, settings, doc }) =>
        settings.privacy === true ? [`${id}/${doc.content[0]?.props.id}/text`] : [],
      );
      expect(placeholders?.findings.map(({ key }) => key)).toEqual(notes);
    },
  );
});

describe("every template's dots between words (#1923)", () => {
  it("keeps each on the line of the word before it, with a fixed space", () => {
    const apart = templates.flatMap(({ template }) =>
      [...JSON.stringify(template.site).matchAll(/.{0,20} ·/gu)].map(([words]) => words),
    );
    expect(apart).toEqual([]);
  });
});

describe("every template's examples to check (#1449)", () => {
  it("are each told apart by their text, and each say why, on every template's pages", () => {
    for (const { id, site } of everySite) {
      const rows = examplesToCheck(site).filter(({ examples }) => examples !== undefined);
      // A row reads "{kind} “{text}” on {page}": no two the same on a page.
      const kinds = new Map<string, string>();
      eachElement(site, (node, on) => {
        kinds.set(`${on}/${node.props.id}`, node.type);
      });
      const names = rows.map(({ place, values }) => {
        const at = place.kind === "element" ? place : undefined;
        return `${at?.on}|${kinds.get(`${at?.on}/${at?.nodeId}`)}|${values?.exampleText}`;
      });
      expect(new Set(names).size, id).toBe(names.length);
      // Each says why: the detail that looks like a fact, or that it's still the example text.
      for (const { key, values } of rows) {
        expect(typeof values?.exampleText, `${id}: ${key}`).toBe("string");
      }
      // The suggested pages' reviews alone are more than twenty.
      expect(rows.length, id).toBeGreaterThan(20);
    }
  });
});

describe("every template's main headings (#982, #1173)", () => {
  it("are one per page, with every recipe of its type, as Site Check counts them", () => {
    // Each template with every recipe of its type, so every page a new site can start with is
    // counted: a page without a Hero has its first section title as its main heading (#1173).
    for (const { template, images } of templates) {
      const site = siteFromTemplate(template, images, {
        name: template.site.settings.general.name,
        theme: template.site.theme,
      });
      for (const recipe of template.category === null ? [] : recipesFor(template.category)) {
        insertRecipePage(site, `recipe-${recipe.id}` as PageId, recipe);
      }
      const report = checkSite({ site, catalogue: CATALOGUE }, "export");
      const result = report.results.find((each) => each.rule === "mainHeading");
      expect(result?.findings ?? [], template.id).toEqual([]);
    }
  });
});

describe("the Blank template (2.15c)", () => {
  const blank = readTemplate(BLANK_TEMPLATE_ID);

  it("is Home, About and Contact, each a short skeleton, with no photos", () => {
    const { site } = blank.template;
    const pages = site.pageOrder.flatMap((id) => {
      const page = site.pages[id];
      return page?.kind === "page" ? [page] : [];
    });
    expect(pages.map((page) => [page.slug, page.title])).toEqual([
      ["home", "Home"],
      ["about", "About"],
      ["contact", "Contact"],
    ]);
    for (const page of pages) {
      expect(
        page.doc.content.map((node) => node.type),
        page.slug,
      ).toEqual(["Section"]);
    }
    expect(site.menu.items).toHaveLength(pages.length);
    expect(blank.images).toEqual([]);
    expect(blank.template.example).toBe(false);
  });
});

describe("readTemplate (2.14a)", () => {
  const tempDir = tempDirFactory("webforge-templates-");

  it("reads a shipped template from the package's folder by default", () => {
    expect(readTemplate("cafe").template.id).toBe("cafe");
  });

  it("refuses a folder whose template says it is another, or that has none", () => {
    const dir = tempDir();
    cpSync(join(TEMPLATES_DIR, "cafe"), join(dir, "other"), { recursive: true });
    expect(() => readTemplate("other", dir)).toThrow("says it is cafe");
    expect(() => readTemplate("missing", dir)).toThrow();
    // A template.json that fails its schema.
    writeFileSync(join(dir, "other", "template.json"), JSON.stringify({ id: "cafe" }));
    expect(() => readTemplate("other", dir)).toThrow();
  });
});

describe("templates at the current site format (#1998)", () => {
  const tempDir = tempDirFactory("webforge-templates-");
  const stored = (dir: string, id: string): unknown =>
    JSON.parse(readFileSync(join(dir, id, "template.json"), "utf8"));

  it("are each stored as the app reads them, so none is migrated when read", () => {
    for (const id of TEMPLATE_IDS) {
      const raw = stored(TEMPLATES_DIR, id);
      expect(currentTemplateJson(raw), `${id} is behind: run pnpm templates-upgrade`).toEqual(raw);
    }
  });

  /** The shipped templates, copied into a folder of their own. */
  function copiedTemplates(): string {
    const dir = tempDir();
    for (const id of TEMPLATE_IDS) {
      cpSync(join(TEMPLATES_DIR, id, "template.json"), join(dir, id, "template.json"));
    }
    return dir;
  }

  /**
   * The template `id` in `dir`, stored as the app doesn't read it: a label with spaces round it,
   * which reading trims. What it was, and what it is now.
   */
  function storedUntrimmed(dir: string, id: string) {
    const original = stored(dir, id) as { site: { settings: { general: object } } };
    const { site } = original;
    const untrimmed = {
      ...original,
      site: {
        ...site,
        settings: {
          ...site.settings,
          general: { ...site.settings.general, labels: { "siteText.menu": "  Our menu  " } },
        },
      },
    };
    writeFileSync(join(dir, id, "template.json"), JSON.stringify(untrimmed));
    return { original, untrimmed };
  }

  it("are rewritten by pnpm templates-upgrade when stored otherwise, and left alone once current", () => {
    const dir = copiedTemplates();
    const others = TEMPLATE_IDS.filter((id) => id !== "blank").map((id) =>
      readFileSync(join(dir, id, "template.json")),
    );
    const { untrimmed } = storedUntrimmed(dir, "blank");

    expect(upgradeTemplates(dir)).toEqual(["blank"]);
    expect(stored(dir, "blank")).toEqual(currentTemplateJson(untrimmed));
    expect(stored(dir, "blank")).toMatchObject({
      site: {
        formatVersion: SITE_FORMAT_VERSION,
        settings: { general: { labels: { "siteText.menu": "Our menu" } } },
      },
    });
    // The others, already as the app reads them, are left byte for byte.
    const after = TEMPLATE_IDS.filter((id) => id !== "blank").map((id) =>
      readFileSync(join(dir, id, "template.json")),
    );
    expect(after.every((bytes, index) => bytes.equals(others[index] ?? Buffer.alloc(0)))).toBe(
      true,
    );
    expect(upgradeTemplates(dir)).toEqual([]);
  });

  it("writes none when one can't be read, so the templates are never half upgraded", () => {
    const dir = copiedTemplates();
    const [first] = TEMPLATE_IDS;
    const { untrimmed } = storedUntrimmed(dir, first);
    writeFileSync(join(dir, "blank", "template.json"), JSON.stringify({ id: "blank" }));

    expect(() => upgradeTemplates(dir)).toThrow();
    expect(stored(dir, first)).toEqual(untrimmed);
  });
});

describe("the image-licence manifest (S5)", () => {
  const image = {
    file: "shop.jpg",
    mediaId: "abcdefghijklmnop",
    name: "shop",
    mimeType: "image/jpeg",
    hash: "a".repeat(64),
    width: 10,
    height: 10,
    alt: "",
    source: "https://example.com/shop",
    author: "Someone",
    licence: "CC0-1.0",
  };

  it("refuses an image without its source, author or licence, or under another licence", () => {
    expect(templateImageSchema.safeParse(image).success).toBe(true);
    for (const key of ["source", "author", "licence"] as const) {
      const { [key]: _left, ...without } = image;
      expect(templateImageSchema.safeParse(without).success, key).toBe(false);
    }
    expect(templateImageSchema.safeParse({ ...image, licence: "CC-BY-4.0" }).success).toBe(false);
  });

  it("refuses a file or a Media id listed twice", () => {
    expect(imageManifestSchema.safeParse([image, image]).success).toBe(false);
    expect(imageManifestSchema.safeParse([image, { ...image, file: "other.jpg" }]).success).toBe(
      false,
    );
  });

  it("keeps images out of a template's own Media", () => {
    const [{ template }] = templates as [(typeof templates)[number]];
    const withMedia = structuredClone(template);
    const [first] = templates[0]?.images ?? [];
    if (first === undefined) throw new Error("The sample template has no image");
    withMedia.site.media = siteFromTemplate(template, [first], {
      name: "x",
      theme: DEFAULT_THEME,
    }).media;
    expect(templateSchema.safeParse(withMedia).success).toBe(false);
  });
});

describe("siteFromTemplate (2.14a)", () => {
  it("starts every template but Blank on Subtle, examples included, and Blank still (MO-2, 5.47)", () => {
    expect(NEW_SITE_ANIMATIONS).toBe("subtle");
    const examples = templates.filter(({ template }) => template.example);
    expect(examples.length).toBeGreaterThan(0);
    for (const { template, images } of templates) {
      const site = siteFromTemplate(template, images, { name: "x", theme: DEFAULT_THEME });
      const { animations, ...rest } = site.theme;
      expect(animations, template.id).toBe(
        template.id === BLANK_TEMPLATE_ID ? undefined : NEW_SITE_ANIMATIONS,
      );
      // Nothing else of the chosen theme changes, and the template's own theme isn't used.
      expect(rest, template.id).toEqual(DEFAULT_THEME);
    }
  });

  it("gives a picture the focal point its images.json sets, and no other one", () => {
    // Trades' banner is a low strip of a photo whose van is below its middle (#2810).
    const trades = templates.find(({ template }) => template.id === "trades");
    if (trades === undefined) throw new Error("no trades template");
    const site = siteFromTemplate(trades.template, trades.images, {
      name: "x",
      theme: DEFAULT_THEME,
    });
    const focals = Object.values(site.media).flatMap((item) =>
      item.kind === "image" && item.focal !== undefined ? [[item.name, item.focal]] : [],
    );
    expect(focals).toEqual([["van", { x: 0.58, y: 0.73 }]]);
  });

  it("keeps a theme's own Animations, when the theme it's given already says", () => {
    const cafe = templates.find(({ template }) => template.id === "cafe");
    if (cafe === undefined) throw new Error("no cafe template");
    const theme = { ...DEFAULT_THEME, animations: "lively" as const };
    expect(
      siteFromTemplate(cafe.template, cafe.images, { name: "x", theme }).theme.animations,
    ).toBe("lively");
  });

  it("sets Subtle on a site, never on the theme it was given or its preset", () => {
    const cafe = templates.find(({ template }) => template.id === "cafe");
    if (cafe === undefined) throw new Error("no cafe template");
    const theme = structuredClone(DEFAULT_THEME);
    siteFromTemplate(cafe.template, cafe.images, { name: "x", theme });
    expect(theme).toEqual(DEFAULT_THEME);
    expect("animations" in DEFAULT_THEME).toBe(false);
  });

  it("leaves AI tools' copies off, as every new site has them (3.15, SEO-12)", () => {
    for (const { template, images } of templates) {
      const site = siteFromTemplate(template, images, { name: "x", theme: DEFAULT_THEME });
      expect(site.settings.search.readableByAi === true, template.id).toBe(false);
    }
  });

  it("gives the site its template's kind of business, for its structured data (3.15)", () => {
    for (const { template, images } of templates) {
      const site = siteFromTemplate(template, images, { name: "x", theme: DEFAULT_THEME });
      expect(site.settings.general.businessType, template.id).toBe(template.category ?? undefined);
    }
    // One the template sets itself is kept.
    const [{ template, images }] = templates as [(typeof templates)[number]];
    const own = structuredClone(template);
    own.site.settings.general.businessType = "shop";
    expect(
      siteFromTemplate(own, images, { name: "x", theme: DEFAULT_THEME }).settings.general
        .businessType,
    ).toBe("shop");
  });

  it("joins the Header to the Hero where its picture is behind the text, in Photographer and Restaurant (HH-8, #1557)", () => {
    const joined = ["photographer", "restaurant"];
    const joinedPages: Record<string, string[]> = {};
    for (const { template, images } of templates) {
      // As New Site and the quick start make it.
      const site = siteFromTemplate(template, images, { name: "x", theme: DEFAULT_THEME });
      const header = site.layout.header.find((node) => node.type === "Header");
      expect(header, template.id).toBeDefined();
      expect(header?.props.background === "section", template.id).toBe(
        joined.includes(template.id),
      );
      joinedPages[template.id] = site.pageOrder.filter(
        (id) =>
          joinedHeaderOf(
            { header: site.layout.header, content: site.pages[id]?.doc.content ?? [] },
            siteLibrary,
          ) !== undefined,
      );
    }
    // Their other pages open on the page's own colours, so the Header keeps its band there (HH-1).
    const home = (id: string) =>
      templates.find(({ template }) => template.id === id)?.template.site.homePageId;
    expect(joinedPages).toEqual({
      ...Object.fromEntries(TEMPLATE_IDS.map((id) => [id, []])),
      ...Object.fromEntries(joined.map((id) => [id, [home(id)]])),
    });
  });

  it("makes the template's site, named and in the chosen theme, with its images in Media", () => {
    const [{ template, images }] = templates as [(typeof templates)[number]];
    const theme = themePreset("dark") ?? DEFAULT_THEME;

    const site = siteFromTemplate(template, images, { name: "Rosa's Bakery", theme });

    expect(siteDocSchema.parse(site)).toEqual(site);
    expect(site.settings.general.name).toBe("Rosa's Bakery");
    // The chosen theme, with Animations on Subtle, as every template but Blank starts (MO-2).
    expect(site.theme).toEqual({ ...theme, animations: NEW_SITE_ANIMATIONS });
    expect(site.theme).not.toBe(theme);
    expect(Object.keys(site.media).toSorted()).toEqual(
      images.map((image) => image.mediaId).toSorted(),
    );
    // The template itself is left as it was.
    expect(Object.keys(template.site.media)).toHaveLength(0);
  });
});

describe("siteFromTemplate with the person's business (QS-2, 3.11)", () => {
  const theme = DEFAULT_THEME;
  const business = {
    description: "Bread and cakes from our own oven",
    phone: "+44 1234 567890",
    email: "rosa@rosas.example",
    address: "1 High Street, Hightown",
    openingHours: [{ days: ["tue" as const], opens: "07:00", closes: "15:00" }],
  };
  /** Every string the site's copy has: its pages, Header and Footer, shared sections and menu. */
  const copyOf = (site: SiteDoc) =>
    JSON.stringify([site.pages, site.layout, site.sharedSections, site.menu]);

  it("puts the person's business in place of every template's sample business", () => {
    for (const { template, images } of templates) {
      const sample = template.site.settings;
      const site = siteFromTemplate(template, images, {
        name: "Rosa's Bakery",
        theme,
        business,
      });

      expect(siteDocSchema.parse(site), template.id).toEqual(site);
      expect(site.settings.general).toMatchObject({
        name: "Rosa's Bakery",
        description: business.description,
      });
      expect(site.settings.contact).toMatchObject({
        businessName: "Rosa's Bakery",
        phone: business.phone,
        email: business.email,
        address: business.address,
        openingHours: business.openingHours,
      });
      const copy = copyOf(site);
      for (const said of [
        sample.general.name,
        sample.contact.phone,
        sample.contact.email,
        sample.contact.address,
      ]) {
        if (said !== undefined) expect(copy, `${template.id}: ${said}`).not.toContain(said);
      }
    }
  });

  it("says what the person does in the home page's Hero, not the sample business's line (#1167)", () => {
    for (const { template, images } of templates) {
      const sampleHero = template.site.pages[template.site.homePageId]?.doc.content.find(
        (node) => node.type === "Hero",
      );
      const site = siteFromTemplate(template, images, { name: "Rosa's Bakery", theme, business });
      const hero = site.pages[site.homePageId]?.doc.content.find((node) => node.type === "Hero");

      if (sampleHero === undefined || typeof sampleHero.props.text !== "string") continue;
      expect(hero?.props.text, template.id).toBe(business.description);
    }
    // Without an answer, the template's line stays (QS-6): Site Check flags it as a placeholder.
    const cafe = readTemplate("cafe");
    const plain = siteFromTemplate(cafe.template, cafe.images, {
      name: "Rosa's Bakery",
      theme,
      business: {},
    });
    const line = plain.pages[plain.homePageId]?.doc.content.find((node) => node.type === "Hero");
    expect(line?.props.text).toBe(
      "Breakfast, lunch and good coffee, in a small and friendly café.",
    );
  });

  it("writes the name into the Footer's text and the pages' own, escaped in rich text", () => {
    const shop = readTemplate("shop");

    const site = siteFromTemplate(shop.template, shop.images, {
      name: "Rosa & Sons",
      theme,
      business: {},
    });

    const footer = JSON.stringify(site.layout.footer);
    expect(footer).toContain("Rosa & Sons\u00a0· Handmade pots");
    expect(copyOf(site)).toContain("<p>Rosa &amp; Sons makes pots, mugs and planters");
    expect(copyOf(site)).not.toContain("Fern &");
  });

  it("calls the person's number from the template's buttons, and keeps no sample contact details (#1254)", () => {
    const cafe = readTemplate("cafe");
    const sample = cafe.template.site.settings.contact;

    const called = siteFromTemplate(cafe.template, cafe.images, {
      name: "Rosa's",
      theme,
      business: { phone: business.phone },
    });
    const skipped = siteFromTemplate(cafe.template, cafe.images, {
      name: "Rosa's",
      theme,
      business: {},
    });

    expect(copyOf(called)).toContain(`"number":"${business.phone}"`);
    // Skipped: Site Settings' contact details are left empty, never the template's samples (#1254).
    expect(skipped.settings.contact.phone).toBeUndefined();
    expect(skipped.settings.contact.email).toBeUndefined();
    expect(skipped.settings.contact.address).toBeUndefined();
    expect(skipped.settings.contact.openingHours).toEqual([]);
    // The page's own copy of the number stays, for Site Check's Sample contact details to find.
    expect(copyOf(skipped)).toContain(`"number":"${sample.phone}"`);
    expect(copyOf(skipped)).not.toContain("The Copper Kettle");
  });

  it("writes what was typed as it is, `$` patterns included (#586 review)", () => {
    const shop = readTemplate("shop");

    const site = siteFromTemplate(shop.template, shop.images, {
      name: "$$ Saver $& Co",
      theme,
      business: {},
    });

    expect(copyOf(site)).toContain("$$ Saver $&amp; Co");
    expect(JSON.stringify(site.layout.footer)).toContain("$$ Saver $& Co");
  });

  it("keeps the quick start's web address and business type in Site Settings (SEO-9)", () => {
    const cafe = readTemplate("cafe");

    const site = siteFromTemplate(cafe.template, cafe.images, {
      name: "Rosa's",
      theme,
      business: { webAddress: "https://rosas.example/", businessType: "food" },
    });

    expect(site.settings.address.url).toBe("https://rosas.example");
    expect(site.settings.general.businessType).toBe("food");
    expect(businessDetailsSchema.safeParse({ businessType: "garage" }).success).toBe(false);
  });

  it("leaves an example's sample business as it is, when no business is given (Try an example)", () => {
    const cafe = readTemplate("cafe");

    const site = siteFromTemplate(cafe.template, cafe.images, { name: "The Copper Kettle", theme });

    expect(copyOf(site)).toBe(copyOf(cafe.template.site));
    expect(site.settings.contact).toEqual(cafe.template.site.settings.contact);
  });

  it("binds each element whose text is the sample business's name, where the element can (QS-2)", () => {
    for (const { template } of templates) {
      const name = template.site.settings.general.name;
      eachElement(template.site, (node) => {
        const fields = CATALOGUE[node.type]?.fields ?? {};
        for (const [field, value] of Object.entries(node.props)) {
          const declared = fields[field];
          const bindable =
            declared !== undefined && "bindable" in declared ? declared.bindable : [];
          if (value !== name || !bindable?.includes("general.name")) continue;
          const bindings = node.props.bindings as Record<string, string> | undefined;
          expect(bindings?.[field], `${template.id} ${node.type}.${field}`).toBe("general.name");
        }
      });
    }
  });
});

describe("page recipes (QS-3, 3.11)", () => {
  it("use only the catalogue's components and icons, and link nowhere", () => {
    for (const recipe of PAGE_RECIPES) {
      // Throws for a component the catalogue doesn't have.
      walkNodes(recipe.content, siteLibrary, (node) => {
        if (typeof node.props.icon === "string") {
          expect(isIconName(node.props.icon), `${recipe.id} ${node.props.icon}`).toBe(true);
        }
        for (const value of Object.values(node.props)) {
          const kind = (value as { readonly kind?: unknown } | null)?.kind;
          expect(kind, `${recipe.id} ${node.type}`).toBeUndefined();
        }
      });
    }
  });

  it("give every business type at least two pages its template doesn't have", () => {
    for (const { template } of templates) {
      if (template.category === null) continue;
      const titles = Object.values(template.site.pages).map((page) => page.title);
      const recipes = recipesFor(template.category);
      expect(recipes.length, template.id).toBeGreaterThanOrEqual(2);
      for (const recipe of recipes) expect(titles, template.id).not.toContain(recipe.title);
    }
  });

  it("add a page to a site made from their type's template, which Site Check finds nothing in", () => {
    for (const { template, images } of templates) {
      if (template.category === null) continue;
      const site = siteFromTemplate(template, images, {
        name: template.site.settings.general.name,
        theme: template.site.theme,
      });
      const notFound = site.pageOrder.at(-1);
      for (const recipe of recipesFor(template.category)) {
        insertRecipePage(site, `recipe-${recipe.id}` as PageId, recipe);
      }

      expect(siteDocSchema.parse(site), template.id).toEqual(site);
      // Before the "Page not found" page, named, described and holding the recipe's sections.
      expect(site.pageOrder.at(-1), template.id).toBe(notFound);
      const [first] = recipesFor(template.category);
      const page = site.pages[`recipe-${first?.id}` as PageId];
      expect(page).toMatchObject({
        title: first?.title,
        settings: { description: first?.description },
        doc: { content: first?.content },
      });
      expect(page?.doc.content).not.toBe(first?.content);
      const report = checkSite({ site, catalogue: CATALOGUE }, "export");
      for (const rule of ["contrast", "underlinedText", "altText", "brokenLinks"]) {
        const result = report.results.find((each) => each.rule === rule);
        const found = result?.findings.filter((finding) => finding.place.kind !== "theme");
        expect(found, `${template.id} ${rule}`).toEqual([]);
      }
    }
  });
});

describe("siteFromTemplate with the Pages step's choices (QS-1, QS-3, 3.11)", () => {
  const trades = readTemplate("trades");
  const make = (pages: { leaveOut: string[]; recipes: string[] }) =>
    siteFromTemplate(trades.template, trades.images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      pages,
    });

  it("leaves out the pages unticked, from the menu too, and the buttons to them (#3089)", () => {
    const site = make({ leaveOut: ["trades-contact"], recipes: [] });

    expect(siteDocSchema.parse(site)).toEqual(site);
    expect(site.pages["trades-contact" as PageId]).toBeUndefined();
    expect(site.pageOrder).not.toContain("trades-contact");
    expect(JSON.stringify(site.menu)).not.toContain("trades-contact");
    const copy = JSON.stringify([site.pages, site.layout, site.sharedSections]);
    expect(copy).not.toContain("trades-contact");
    expect(copy).not.toContain(`"pageId":"${site.homePageId}"`);
    const report = checkSite({ site, catalogue: CATALOGUE }, "export");
    expect(report.results.find((each) => each.rule === "brokenLinks")?.findings).toEqual([]);
  });

  it("adds a page for each recipe ticked, in that order, before 'Page not found'", () => {
    const site = make({ leaveOut: [], recipes: ["trades-faq", "trades-reviews"] });

    const titles = site.pageOrder.map((id) => site.pages[id]?.title);
    expect(titles.slice(-3)).toEqual(["FAQ", "Reviews", "Page not found"]);
    expect(site.pageOrder).toHaveLength(trades.template.site.pageOrder.length + 2);
  });

  it("keeps the home page and 'Page not found', and passes over ids it doesn't know", () => {
    const site = make({
      leaveOut: ["trades-home", "trades-not-found", "nowhere"],
      recipes: ["no-such-recipe"],
    });

    expect(site.pageOrder).toEqual(trades.template.site.pageOrder);
  });
});
