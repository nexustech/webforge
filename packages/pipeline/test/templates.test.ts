import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUSINESS_KINDS, pageId, type SiteDoc, siteToSnapshot } from "@webforge/model";
import { checkBuiltPages } from "@webforge/site-check";
import { siteLibrary } from "@webforge/site-components";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { insertRecipePage, recipesFor, siteFromTemplate } from "@webforge/templates";
import { readTemplate, readTemplates, type TemplateFolder } from "@webforge/templates/node";
import { headingSkips, imagesWithoutSrc } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { THEME_PRESETS, themePreset } from "@webforge/themes";
import { transform } from "lightningcss";
import { beforeAll, describe, expect, it } from "vitest";
import { buildSiteCss, classCandidates } from "../src/css.js";
import { minifiedCss, minifiedHtml } from "../src/minify.js";
import { loadNodeResources } from "../src/node-resources.js";
import { siteWeights } from "../src/page-weight.js";
import { postalAddressOf } from "../src/postal-address.js";
import type { ImageCache, PipelineResources } from "../src/resources.js";
import { buildSite } from "../src/site-build/run.js";
import { businessDataSchema, websiteDataSchema } from "../src/structured-data.js";
import { readAsBrowser } from "./support/read-as-browser.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

// Every template's export, as a site made from it starts (3.3): its pages as reviewed golden files,
// and the files it writes. A change to a component, a theme or the pipeline that changes an
// exported page shows up here, to review and accept with `vitest -u`.
//
// A page depends on its images' sizes, not on their encoded bytes. So the image cache here answers
// each image's plan from its file's header, and gives stand-in bytes for its encodings: the pages
// are exactly what a real export writes, without encoding some 60 photos (about 145 s). The
// encodings themselves are tested with the sample site (build.test.ts) and in images.test.ts. If
// the cache's keys or plan change, nothing is found here and the build encodes for real: slower,
// never wrong.

let resources: PipelineResources;

/**
 * `css` parsed and minified again by lightningcss: two stylesheets that mean the same give the same.
 * lightningcss keeps what it doesn't parse fully (`color-mix(in lab, red, red)` in `@supports`) as
 * written, so whitespace beside commas and brackets, which never matters there, is left out.
 */
const normalised = (css: string) =>
  new TextDecoder()
    .decode(
      transform({ filename: "site.css", code: new TextEncoder().encode(css), minify: true }).code,
    )
    .replace(/\s*([,()])\s*/g, "$1");

/** Every class the templates' pages use, gathered as each is built, for the themes' check. */
const everyClass = new Set<string>();

beforeAll(async () => {
  resources = await loadNodeResources();
}, scaledTestTimeout(60_000));

/** An image's width and height from its PNG or JPEG header; `undefined` for anything else. */
function sizeOf(data: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data[0] === 0x89 && data[1] === 0x50) {
    // PNG: IHDR is the first chunk. A colour type with alpha could be transparent: not answered.
    const colourType = data[25];
    if (colourType === 4 || colourType === 6) return undefined;
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (data[0] === 0xff && data[1] === 0xd8) {
    let at = 2;
    while (at + 9 < data.length) {
      const marker = data[at + 1] ?? 0;
      const length = view.getUint16(at + 2);
      const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isFrame) return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
      at += 2 + length;
    }
  }
  return undefined;
}

/** A cache that knows `images`' plans, by SHA-256, and stands in for every encoding. */
function plansOnly(images: ReadonlyMap<string, Uint8Array>): ImageCache {
  const plans = new Map(
    [...images].flatMap(([hash, data]) => {
      const size = sizeOf(data);
      return size === undefined ? [] : [[hash, { ...size, transparent: false }] as const];
    }),
  );
  return {
    async get(key) {
      const [part, crop, hash] = key.split("/").reverse();
      if (crop !== "whole" || hash === undefined || !plans.has(hash)) return undefined;
      return part === "plan"
        ? new TextEncoder().encode(JSON.stringify(plans.get(hash)))
        : new Uint8Array([0]);
    },
    async set() {},
  };
}

/** An exported page as visitors see it: without its structured data, which repeats its values. */
const visibleOf = (html: string) =>
  html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");

/** The JSON-LD objects an exported page carries, parsed (3.15, SEO-1). */
function structuredDataOf(html: string): unknown[] {
  const tags = html.matchAll(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/g);
  return [...tags].map((match) => JSON.parse(match[1] ?? "null") as unknown);
}

/** The site as `folder`'s images and the resources above export it. */
function exportOf(site: SiteDoc, { images, imagesDir }: TemplateFolder) {
  const blobs = new Map(
    images.map((image) => [image.hash, new Uint8Array(readFileSync(join(imagesDir, image.file)))]),
  );
  return buildSite(siteToSnapshot(site, blobs), siteLibrary, {
    ...resources,
    imageCache: plansOnly(blobs),
  });
}

describe.each(readTemplates().map((folder) => [folder.template.id, folder] as const))(
  "the %s template's export",
  (id, folder) => {
    const { template, images } = folder;
    const theme = themePreset(template.site.theme.preset) ?? template.site.theme;
    const site = siteFromTemplate(template, images, {
      name: template.site.settings.general.name,
      theme,
    });
    /** The site built once for both tests, as a new site from the template exports. */
    let building: ReturnType<typeof buildSite> | undefined;
    const build = () => {
      building ??= exportOf(site, folder);
      return building;
    };
    const page = async (path: string) => {
      const data = (await build()).files.get(path);
      return data === undefined ? undefined : new TextDecoder().decode(data);
    };

    it(
      "writes the reviewed pages and files",
      async () => {
        const built = await build();

        expect([...built.files.keys()]).toMatchSnapshot();
        // A new site from a template has no form service yet, nor a Newsletter its address: its
        // forms say so (3.7), and nothing else does.
        for (const warning of built.report.warnings) {
          expect(warning, id).toMatchObject({ code: "form-unset" });
          expect(["noService", "noAddress"], id).toContain(warning.detail);
        }
        for (const [path, data] of built.files) {
          const text = new TextDecoder().decode(data);
          if (path.endsWith(".css")) {
            // Minify output's stylesheet means the same (3.3).
            expect(normalised(minifiedCss(text)), path).toBe(normalised(text));
          }
          if (!path.endsWith(".html")) continue;
          // So does its page (#3127).
          const small = await minifiedHtml(text);
          expect(small.length, path).toBeLessThan(text.length);
          expect(small, path).not.toContain("<!--");
          expect(readAsBrowser(small), path).toBe(readAsBrowser(text));
          for (const name of classCandidates(text)) everyClass.add(name);
          await expect(text).toMatchFileSnapshot(`golden/templates/${id}/${path}`);
        }
      },
      scaledTestTimeout(60_000),
    );

    it(
      "has no page that's large on a phone, in fonts or before its first view, for Site Check (#2286)",
      async () => {
        const built = await build();
        // The encodings are stand-ins here: each picture counts as its whole original, more than any
        // file a phone picks.
        const originals = new Map(
          images.map((image) => [
            image.name,
            new Uint8Array(readFileSync(join(folder.imagesDir, image.file)).byteLength),
          ]),
        );
        const files = new Map(
          [...built.files].map(([path, data]) => {
            const name = /^assets\/img\/(.+)-\d+\.\w+$/.exec(path)?.[1] ?? "";
            return [path, originals.get(name) ?? data] as const;
          }),
        );
        const snapshot = siteToSnapshot(site, new Map());
        const weights = siteWeights(
          { ...built, files },
          { ...snapshot, media: Object.values(site.media) },
        );
        expect(weights.pages.length, id).toBeGreaterThan(0);
        const found = checkBuiltPages({ site, catalogue: CATALOGUE, weights }).results;
        expect(
          found.flatMap(({ rule, findings }) => findings.map(({ key }) => `${rule} ${key}`)),
        ).toEqual([]);
      },
      scaledTestTimeout(60_000),
    );

    it(
      "gives every page exactly one main heading, its first section title where it has none (#1173)",
      async () => {
        const built = await build();
        for (const [path, data] of built.files) {
          if (!path.endsWith(".html")) continue;
          const html = new TextDecoder().decode(data);
          expect(html.match(/<h1[\s>]/g)?.length ?? 0, `${id}: ${path}`).toBe(1);
        }
      },
      scaledTestTimeout(60_000),
    );

    it(
      "never skips a heading level on any page, its small titles' and Footer's included (#1922)",
      async () => {
        const built = await build();
        for (const [path, data] of built.files) {
          if (!path.endsWith(".html")) continue;
          expect(headingSkips(new TextDecoder().decode(data)), `${id}: ${path}`).toEqual([]);
        }
      },
      scaledTestTimeout(60_000),
    );

    it(
      "writes no <img> without a src, a lightbox's included, which the HTML standard requires (#1924)",
      async () => {
        const built = await build();
        for (const [path, data] of built.files) {
          if (!path.endsWith(".html")) continue;
          expect(imagesWithoutSrc(new TextDecoder().decode(data)), `${id}: ${path}`).toEqual([]);
        }
      },
      scaledTestTimeout(60_000),
    );

    it(
      "marks up its home page for search engines from its Site Settings (SEO-1, #621)",
      async () => {
        const { general, contact } = site.settings;
        const [website, business, ...more] = structuredDataOf((await page("index.html")) ?? "");
        expect(websiteDataSchema.parse(website)).toMatchObject({
          "@type": "WebSite",
          name: general.name,
        });
        expect(more).toEqual([]);
        // A personal site, and Blank with no type, address or hours, is a website only.
        const type = general.businessType;
        if (type === undefined || type === "personal") {
          expect(business, id).toBeUndefined();
          return;
        }
        const kinds: readonly string[] = BUSINESS_KINDS[type];
        const data = businessDataSchema.parse(business);
        expect(data, id).toMatchObject({
          "@type": general.businessKind ?? kinds[0],
          name: contact.businessName ?? general.name,
        });
        // What the page shows is there, as Site Settings say it; what it doesn't show isn't.
        const home = visibleOf((await page("index.html")) ?? "");
        const street = contact.address?.split(/[\n,]/)[0]?.trim();
        const shows = (value: string | undefined) => value !== undefined && home.includes(value);
        // A phone number is shown as itself, or by the Contact buttons' link that calls it.
        const dials = (value: string | undefined) =>
          value !== undefined &&
          home.includes(`href="tel:${value.replace(/[^0-9+]/g, "")}" class="site-contact-button`);
        expect(data.telephone, `${id}: telephone`).toBe(
          shows(contact.phone) || dials(contact.phone) ? contact.phone : undefined,
        );
        expect(data.email, `${id}: email`).toBe(shows(contact.email) ? contact.email : undefined);
        if (shows(street)) expect(data.address?.streetAddress, id).toContain(street);
        else expect(data.address, `${id}: address`).toBeUndefined();

        // The first page with *Opening hours and contact* carries all of them, Home when it has one
        // (Café's, #1558): required wherever the template has one, found by what it shows, not by
        // its structured data. Its section, not its column form in the Footer, which every page
        // shows (HF-4, 5.39).
        const built = await build();
        const contactPage = ["index.html", ...built.files.keys()].find(
          (path) =>
            path.endsWith(".html") &&
            /<section class="site-contact[ "]/.test(
              new TextDecoder().decode(built.files.get(path)),
            ),
        );
        const hasDetails =
          contact.phone !== undefined ||
          contact.address !== undefined ||
          contact.openingHours.length > 0;
        if (contactPage === undefined || !hasDetails) return;
        const [shown, ...others] = structuredDataOf((await page(contactPage)) ?? "").slice(
          contactPage === "index.html" ? 1 : 0,
        );
        expect(shown, `${id}: ${contactPage} has no structured data`).toBeDefined();
        expect(others).toEqual([]);
        const details = businessDataSchema.parse(shown);
        expect(details.telephone, contactPage).toBe(contact.phone);
        expect(details.email, contactPage).toBe(contact.email);
        if (contact.address === undefined) {
          expect(details.address).toBeUndefined();
        } else {
          // The street, the town and the postcode, from the address as typed.
          const parsed = details.address?.streetAddress ?? "";
          expect(parsed.length, contactPage).toBeGreaterThan(0);
          expect(contact.address.startsWith(parsed), contactPage).toBe(true);
          expect(details.address?.addressLocality, contactPage).toBeDefined();
          expect(details.address?.postalCode, contactPage).toBeDefined();
        }
        expect(details.openingHoursSpecification?.length ?? 0, contactPage).toBe(
          contact.openingHours.length,
        );
      },
      scaledTestTimeout(60_000),
    );
  },
);

describe("every theme's stylesheet, minified (3.3)", () => {
  it.each(THEME_PRESETS.map((theme) => [theme.preset, theme] as const))(
    "means the same in %s",
    async (_name, theme) => {
      // The templates' classes, or a sample of the theme's own when this runs alone.
      const candidates = everyClass.size > 0 ? [...everyClass] : ["btn", "card", "site-heading"];
      const css = await buildSiteCss(resources, { theme, candidates, fontsUrl: "../fonts/" });

      expect(normalised(minifiedCss(css))).toBe(normalised(css));
    },
  );
});

/** The sample business of `site`, as its texts could give it away: its name, its place, its hours. */
function sampleOf({ settings: { general, contact } }: SiteDoc): string[] {
  const words = [general.name, contact.openingHoursNote].filter((each) => each !== undefined);
  if (contact.address === undefined) return words;
  const at = postalAddressOf(contact.address, "en-GB");
  const parts = [at?.streetAddress, at?.addressLocality, at?.postalCode];
  // Each part there is to look for, so an address read as one line can't pass on nothing.
  expect(parts.every((part) => part !== undefined && part !== "")).toBe(true);
  // A street's lines are said by themselves, its number with it or not.
  const streets = (at?.streetAddress ?? "").split(",").map((line) => line.trim());
  return [
    ...words,
    ...streets,
    ...streets.map((line) => line.replace(/^\d+\s+/, "")),
    ...parts.slice(1).filter((part) => part !== undefined),
  ];
}

// Every template but Blank, which has no sample business.
const samples = readTemplates()
  .filter(({ template }) => template.category !== null)
  .map((folder) => [folder.template.id, folder] as const);

describe.each(samples)("a site made from %s for another business (#3062)", (_id, folder) => {
  const { template, images } = folder;
  const theme = themePreset(template.site.theme.preset) ?? template.site.theme;
  const sample = sampleOf(template.site);

  /** What the export of `site` says, an `&` and a quote as people read them, not escaped. */
  const wordsOf = async (site: SiteDoc) =>
    [...(await exportOf(site, folder)).files]
      .filter(([path]) => !path.startsWith("images/"))
      .map(([path, data]) => `${path}\n${new TextDecoder().decode(data)}`)
      .join("\n")
      .replaceAll("&amp;", "&")
      .replaceAll("&#x27;", "'")
      .replaceAll("\\u0026", "&");

  const answers: [string, { address?: string }][] = [["no address given", {}]];
  if (template.site.settings.contact.address !== undefined) {
    answers.push(["its own address", { address: "14 Mill Road, Truro TR1 2AB" }]);
  }

  it.each(answers)(
    "exports no trace of the sample's name, place or hours, with %s",
    async (_, given) => {
      const name = template.site.settings.general.name;
      const example = await wordsOf(siteFromTemplate(template, images, { name, theme }));
      // The sample's own export says all of it, so the search below can find it.
      expect(sample.filter((words) => !example.includes(words))).toEqual([]);

      const business = { businessType: template.category ?? undefined, ...given };
      const site = siteFromTemplate(template, images, { name: "Sam's Fixes", theme, business });
      // With every page the quick start suggests for its type.
      for (const recipe of template.category === null ? [] : recipesFor(template.category)) {
        insertRecipePage(site, pageId(`suggested-${recipe.id}`), recipe);
      }
      const text = await wordsOf(site);
      expect(text).toContain("Fixes\u00a0· ");
      expect(sample.filter((words) => text.includes(words))).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );
});

describe("a site made from Repair", () => {
  const folder = readTemplate("repair");
  const { template, images } = folder;
  const theme = themePreset(template.site.theme.preset) ?? template.site.theme;

  it(
    "doesn't tell search engines it's a building trade, which Trades' first kind says",
    async () => {
      const business = { businessType: "trades" } as const;
      const site = siteFromTemplate(template, images, { name: "Sam's Fixes", theme, business });
      const home = (await exportOf(site, folder)).files.get("index.html");
      const [, data] = structuredDataOf(new TextDecoder().decode(home));
      expect(businessDataSchema.parse(data)["@type"]).toBe("LocalBusiness");
    },
    scaledTestTimeout(60_000),
  );
});
