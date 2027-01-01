import { scaledTestTimeout } from "@webforge/test-run";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { siteDocArbitrary } from "../test/arbitraries.js";
import v24Site from "../test/fixtures/v24/site.json" with { type: "json" };
import v25Site from "../test/fixtures/v25/site.json" with { type: "json" };
import v26Site from "../test/fixtures/v26/site.json" with { type: "json" };
import v27Site from "../test/fixtures/v27/site.json" with { type: "json" };
import v28Site from "../test/fixtures/v28/site.json" with { type: "json" };
import v29Site from "../test/fixtures/v29/site.json" with { type: "json" };
import v30Site from "../test/fixtures/v30/site.json" with { type: "json" };
import v31Site from "../test/fixtures/v31/site.json" with { type: "json" };
import v32Site from "../test/fixtures/v32/site.json" with { type: "json" };
import v33Site from "../test/fixtures/v33/site.json" with { type: "json" };
import {
  MIGRATIONS,
  migrateSite,
  migrateSiteWith,
  type RawSite,
  SITE_CHAIN,
  SiteFormatError,
  type SiteMigration,
} from "./migrations.js";
import { OLDEST_SITE_FORMAT, SITE_FORMAT_VERSION, type SiteDoc } from "./site-doc.js";
import { testSite } from "./testing.js";

function formatError(run: () => unknown): SiteFormatError {
  try {
    run();
  } catch (error) {
    if (error instanceof SiteFormatError) return error;
    throw error;
  }
  throw new Error("expected a SiteFormatError");
}

/** Format 24 → 25 (`MIGRATIONS[24]`). */
const themeAnimations =
  MIGRATIONS[24] ??
  ((): never => {
    throw new Error("No migration from format 24");
  });

/** Format 25 → 26 (`MIGRATIONS[25]`). */
const siteComponents =
  MIGRATIONS[25] ??
  ((): never => {
    throw new Error("No migration from format 25");
  });

/** Format 26 → 27 (`MIGRATIONS[26]`). */
const featureRows =
  MIGRATIONS[26] ??
  ((): never => {
    throw new Error("No migration from format 26");
  });

/** Format 27 → 28 (`MIGRATIONS[27]`). */
const testimonialLayouts =
  MIGRATIONS[27] ??
  ((): never => {
    throw new Error("No migration from format 27");
  });

/** Format 28 → 29 (`MIGRATIONS[28]`). */
const richListItems =
  MIGRATIONS[28] ??
  ((): never => {
    throw new Error("No migration from format 28");
  });

/** Format 29 → 30 (`MIGRATIONS[29]`). */
const appOrProduct =
  MIGRATIONS[29] ??
  ((): never => {
    throw new Error("No migration from format 29");
  });

/** Format 30 → 31 (`MIGRATIONS[30]`). */
const galleryRow =
  MIGRATIONS[30] ??
  ((): never => {
    throw new Error("No migration from format 30");
  });

/** Format 31 → 32 (`MIGRATIONS[31]`). */
const logosStrip =
  MIGRATIONS[31] ??
  ((): never => {
    throw new Error("No migration from format 31");
  });

/** Format 32 → 33 (`MIGRATIONS[32]`). */
const playfulLook =
  MIGRATIONS[32] ??
  ((): never => {
    throw new Error("No migration from format 32");
  });

/**
 * The site format 0.6.0 saves at: the release a site older than the floor is sent to (5.53). It
 * opens every older format and saves at this one, so the floor can be no higher.
 */
const RELEASE_0_6_0_FORMAT = 25;

describe("migrateSite", () => {
  it("opens the format 33 fixture unchanged, with tags, turns, a tilt and a hard shadow (#1574)", () => {
    const site = migrateSite(v33Site);

    expect(site).toEqual(v33Site);
    expect(site.theme.shadow).toBe("hard");
    const content = site.pages[site.homePageId]?.doc.content ?? [];
    expect(content.find(({ type }) => type === "Steps")?.props).toMatchObject({
      variant: "cards",
      cardColors: "turns",
    });
    const tags = content.find(({ props }) => props.id === "tags-section");
    expect(tags?.props.content).toMatchObject([
      { props: { style: "tags", tagColors: "turns" } },
      { props: { lookTilt: { $responsive: { desktop: "left", mobile: "none" } } } },
    ]);
  });

  it("is refused as a newer format by a build that reads format 32, never opened to draw tags as a list (#1574)", () => {
    const error = formatError(() =>
      migrateSiteWith(v33Site, { migrations: MIGRATIONS, currentVersion: 32 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(33);
  });

  it("opens the format 32 fixture as format 33, as it was, its logos in a strip (#2093)", () => {
    const site = migrateSite(v32Site);

    expect(site).toEqual({ ...v32Site, formatVersion: 33 });
    expect(playfulLook({ formatVersion: 32 })).toEqual({ formatVersion: 33 });
    const logos = site.pages[site.homePageId]?.doc.content.find(({ type }) => type === "Logos");
    expect(logos?.props).toMatchObject({
      variant: "strip",
      speed: "medium",
      direction: "backwards",
    });
  });

  it("is refused as a newer format by a build that reads format 31, never opened to draw a strip as a row (#2093)", () => {
    const error = formatError(() =>
      migrateSiteWith(v32Site, { migrations: MIGRATIONS, currentVersion: 31 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(32);
  });

  it("opens the format 31 fixture as format 33, as it was, its Gallery a Row with text (#1667)", () => {
    const site = migrateSite(v31Site);

    expect(site).toEqual({ ...v31Site, formatVersion: 33 });
    expect(logosStrip({ formatVersion: 31 })).toEqual({ formatVersion: 32 });
    const gallery = site.pages[site.homePageId]?.doc.content.find(({ type }) => type === "Gallery");
    expect(gallery?.props).toMatchObject({
      variant: "row",
      showText: true,
      text: "<p>Straight from the oven.</p>",
    });
  });

  it("is refused as a newer format by a build that reads format 30, never opened to draw a row as a grid (#1667)", () => {
    const error = formatError(() =>
      migrateSiteWith(v31Site, { migrations: MIGRATIONS, currentVersion: 30 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(31);
  });

  it("opens the format 30 fixture as format 33, as it was, its business a new app or product (#1634)", () => {
    const site = migrateSite(v30Site);

    expect(site).toEqual({ ...v30Site, formatVersion: 33 });
    expect(galleryRow({ formatVersion: 30 })).toEqual({ formatVersion: 31 });
    expect(site.settings.general).toMatchObject({
      businessType: "services",
      businessKind: "Organization",
    });
  });

  it("is refused as a newer format by a build that reads format 29, never as damaged (#1634)", () => {
    const error = formatError(() =>
      migrateSiteWith(v30Site, { migrations: MIGRATIONS, currentVersion: 29 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(30);
  });

  it("opens the format 29 fixture as format 33, as it was, a picture, a link and rich text in a list's item (#2942)", () => {
    const site = migrateSite(v29Site);

    expect(site).toEqual({ ...v29Site, formatVersion: 33 });
    expect(appOrProduct({ formatVersion: 29 })).toEqual({ formatVersion: 30 });
    const team = site.pages[site.homePageId]?.doc.content.find(
      (node) => node.type === "custom:teamcards0000000",
    );
    expect(team?.props.members).toMatchObject([
      {
        photo: { mediaId: "hero000000000000" },
        more: { kind: "url" },
        bio: "<p>Up at <strong>four</strong>.</p>",
      },
      { id: "tom" },
    ]);
  });

  it("is refused as a newer format by a build that reads format 28, never as damaged (#2942)", () => {
    const error = formatError(() =>
      migrateSiteWith(v29Site, { migrations: MIGRATIONS, currentVersion: 28 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(29);
  });

  it("opens the format 28 fixture as format 33, as it was, its testimonials one at a time and in a wall (#1597, #1601)", () => {
    const site = migrateSite(v28Site);

    expect(site).toEqual({ ...v28Site, formatVersion: 33 });
    expect(richListItems({ formatVersion: 28 })).toEqual({ formatVersion: 29 });
    const testimonials = site.pages[site.homePageId]?.doc.content.filter(
      (node) => node.type === "Testimonials",
    );
    expect(testimonials?.map((node) => node.props.variant)).toEqual(["single", "wall"]);
    expect(testimonials?.[0]?.props).toMatchObject({ overallRating: "4.9", dots: "under" });
  });

  it("is refused as a newer format by a build that reads format 27, never opened to draw a wall as cards", () => {
    const error = formatError(() =>
      migrateSiteWith(v28Site, { migrations: MIGRATIONS, currentVersion: 27 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(28);
  });

  it("opens the format 27 fixture as format 33, as it was, its features in rows (#1635)", () => {
    const site = migrateSite(v27Site);

    expect(site).toEqual({ ...v27Site, formatVersion: 33 });
    expect(testimonialLayouts({ formatVersion: 27 })).toEqual({ formatVersion: 28 });
    expect(JSON.stringify(site)).toContain('"variant":"rows"');
  });

  it("opens the format 26 fixture as format 33, as it was, with its own component (C1, #1635)", () => {
    const site = migrateSite(v26Site);

    expect(site).toEqual({ ...v26Site, formatVersion: 33 });
    expect(featureRows({ formatVersion: 26 })).toEqual({ formatVersion: 27 });
    expect(Object.values(site.components).map((component) => component.type)).toEqual([
      "custom:pricecard0000000",
    ]);
  });

  it("opens the format 25 fixture as format 33, as it was, with no components of its own (C1)", () => {
    const site = migrateSite(v25Site);

    expect(site).toEqual({ ...v25Site, formatVersion: 33, components: {} });
    expect(site.theme.animations).toBe("subtle");
    expect(siteComponents({ formatVersion: 25 })).toEqual({ formatVersion: 26, components: {} });
  });

  it("keeps a part its format 25 site already has, for the schema to check (C1)", () => {
    const components = { a: { id: "a" } };

    expect(siteComponents({ formatVersion: 25, components })).toEqual({
      formatVersion: 26,
      components,
    });
    expect(formatError(() => migrateSite({ ...v25Site, components })).code).toBe("invalid");
  });

  it("opens the format 24 fixture as format 33, as it was, its Animations Off (MO-1)", () => {
    const site = migrateSite(v24Site);

    expect(site).toEqual({ ...v24Site, formatVersion: 33, components: {} });
    expect(site.theme.animations).toBeUndefined();
    expect(themeAnimations({ formatVersion: 24 })).toEqual({ formatVersion: 25 });
  });

  it("is refused as a newer format by a build that reads format 24, never opened to lose its Animations", () => {
    const error = formatError(() =>
      migrateSiteWith(v25Site, { migrations: MIGRATIONS, currentVersion: 24 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(25);
  });

  it("is refused as a newer format by a build that reads format 25, as 0.6.0 does, never opened to lose its components (C1)", () => {
    const error = formatError(() =>
      migrateSiteWith(v26Site, { migrations: MIGRATIONS, currentVersion: RELEASE_0_6_0_FORMAT }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(26);
  });

  it("is refused as a newer format by a build that reads format 26, never opened to draw its rows as cards (#1635)", () => {
    const error = formatError(() =>
      migrateSiteWith(v27Site, { migrations: MIGRATIONS, currentVersion: 26 }),
    );

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(27);
  });

  it("keeps the format 24 fixture's Gallery settings and a picture's link (#1531)", () => {
    const site = migrateSite(v24Site);

    expect(JSON.stringify(site)).toContain('"across":"6"');
    expect(JSON.stringify(site)).toContain('"pageId":"cakes00000000000"');
  });

  it("refuses every format before the floor as older, saying which, and reads the floor (5.53)", () => {
    for (let version = 1; version < OLDEST_SITE_FORMAT; version++) {
      const error = formatError(() => migrateSite({ ...v24Site, formatVersion: version }));
      expect(error.code, `format ${version}`).toBe("older-format");
      expect(error.formatVersion).toBe(version);
    }
    expect(migrateSite(v24Site).formatVersion).toBe(SITE_FORMAT_VERSION);
  });

  it("has its floor no higher than the format of the release its message names (5.53)", () => {
    // "Open it in 0.6.0, save it": 0.6.0 must save at a format this build opens.
    expect(OLDEST_SITE_FORMAT).toBeLessThanOrEqual(RELEASE_0_6_0_FORMAT);
    expect(SITE_CHAIN).toEqual({
      migrations: MIGRATIONS,
      currentVersion: SITE_FORMAT_VERSION,
      oldestVersion: OLDEST_SITE_FORMAT,
    });
  });

  it("opens a new site after a JSON round trip", () => {
    const site = testSite();

    expect(migrateSite(JSON.parse(JSON.stringify(site)))).toEqual(site);
  });

  it("has a migration step for every format from the floor, and none before it", () => {
    for (let version = OLDEST_SITE_FORMAT; version < SITE_FORMAT_VERSION; version++) {
      expect(MIGRATIONS[version]).toBeTypeOf("function");
    }
    expect(Object.keys(MIGRATIONS).map(Number)).toEqual(
      Array.from(
        { length: SITE_FORMAT_VERSION - OLDEST_SITE_FORMAT },
        (_, index) => OLDEST_SITE_FORMAT + index,
      ),
    );
  });

  it("reports a newer format, so the site can open read-only", () => {
    const error = formatError(() => migrateSite({ ...v27Site, formatVersion: 99 }));

    expect(error.code).toBe("newer-format");
    expect(error.formatVersion).toBe(99);
  });

  it.each([null, [], "site", 1, {}, { formatVersion: 0 }, { formatVersion: 1.5 }])(
    "rejects %j as not a site",
    (raw) => {
      expect(formatError(() => migrateSite(raw)).code).toBe("invalid");
    },
  );

  it("rejects a site that fails validation, naming fields but none of the site's text", () => {
    const broken = {
      ...v24Site,
      pageOrder: ["home000000000000"],
      settings: { ...v24Site.settings, general: { ...v24Site.settings.general, name: "" } },
    };

    const error = formatError(() => migrateSite(broken));

    expect(error.code).toBe("invalid");
    expect(error.formatVersion).toBe(24);
    expect(error.message).toContain("settings.general.name");
    expect(error.message).toContain("pageOrder");
    expect(error.message).not.toContain("Rosa");
    expect(error.cause).toBeUndefined();
  });
});

describe("migrateSiteWith", () => {
  // A pretend history: format 1 had `theme` as a string, format 2 renamed `title` to `name`.
  const migrations: Record<number, SiteMigration> = {
    1: (site) => ({ ...site, formatVersion: 2, theme: { name: site.theme } }),
    2: ({ title, ...site }) => ({ ...site, formatVersion: 3, name: title }),
  };

  it("runs every step from the document's version to the current one, in order", () => {
    const migrated = migrateSiteWith(
      { formatVersion: 1, theme: "cupcake", title: "Rosa" },
      { migrations, currentVersion: 3 },
    );

    expect(migrated).toEqual({ formatVersion: 3, theme: { name: "cupcake" }, name: "Rosa" });
  });

  it("starts in the middle of the chain for newer documents", () => {
    const migrated = migrateSiteWith(
      { formatVersion: 2, theme: { name: "light" }, title: "Rosa" },
      { migrations, currentVersion: 3 },
    );

    expect(migrated).toEqual({ formatVersion: 3, theme: { name: "light" }, name: "Rosa" });
  });

  it("never changes the caller's document", () => {
    const raw = { formatVersion: 1, theme: "cupcake", nested: { title: "x" } };
    const mutating: SiteMigration = (site: RawSite) => {
      (site.nested as { title: string }).title = "changed";
      return { ...site, formatVersion: 2 };
    };

    migrateSiteWith(raw, { migrations: { 1: mutating }, currentVersion: 2 });

    expect(raw.nested.title).toBe("x");
  });

  it("returns a current document as it is, and rejects one that isn't JSON before migrating it", () => {
    const current = { formatVersion: 2, theme: "light" };
    expect(migrateSiteWith(current, { migrations, currentVersion: 2 })).toBe(current);

    const cyclic: Record<string, unknown> = { formatVersion: 1 };
    cyclic.self = cyclic;
    expect(
      formatError(() => migrateSiteWith(cyclic, { migrations, currentVersion: 2 })).message,
    ).toBe("The site is not JSON");
  });

  it("refuses a document older than its floor before running any step", () => {
    const error = formatError(() =>
      migrateSiteWith(
        { formatVersion: 1, theme: "cupcake" },
        { migrations, currentVersion: 3, oldestVersion: 2 },
      ),
    );
    expect(error.code).toBe("older-format");
    expect(error.formatVersion).toBe(1);
    expect(error.message).toBe("The site has format 1; this build reads from 2");
    // Without a floor, any version the chain has a step from is read.
    expect(
      migrateSiteWith({ formatVersion: 1, theme: "x" }, { migrations, currentVersion: 2 }),
    ).toEqual({
      formatVersion: 2,
      theme: { name: "x" },
    });
  });

  it("fails on a gap in the chain or a step that doesn't bump the version", () => {
    expect(
      formatError(() =>
        migrateSiteWith({ formatVersion: 1 }, { migrations: {}, currentVersion: 2 }),
      ).message,
    ).toBe("No migration from format 1");
    const stuck: SiteMigration = (site) => site;
    expect(
      formatError(() =>
        migrateSiteWith({ formatVersion: 1 }, { migrations: { 1: stuck }, currentVersion: 2 }),
      ).message,
    ).toBe("Migration from format 1 did not bump it");
    const bug = new TypeError("site.pages is undefined");
    const failing: SiteMigration = () => {
      throw bug;
    };
    const failed = formatError(() =>
      migrateSiteWith({ formatVersion: 1 }, { migrations: { 1: failing }, currentVersion: 2 }),
    );
    expect(failed.message).toBe("Migration from format 1 failed");
    // What the step threw stays, so a bug in it reads differently from a bad file.
    expect(failed.cause).toBe(bug);
  });
});

describe("migrateSite with a malformed file (R14)", () => {
  /** A section nested `depth` times inside itself, built without recursion. */
  function nested(depth: number) {
    const top = { type: "Section", props: { id: "s0", content: [] as unknown[] } };
    let parent = top;
    for (let level = 1; level < depth; level++) {
      const child = { type: "Section", props: { id: `s${level}`, content: [] as unknown[] } };
      parent.props.content.push(child);
      parent = child;
    }
    return top;
  }
  const withContent = (site: typeof v27Site, content: unknown[], formatVersion: number) => ({
    ...site,
    formatVersion,
    pages: {
      ...site.pages,
      home000000000000: {
        ...site.pages.home000000000000,
        doc: { ...site.pages.home000000000000.doc, content },
      },
    },
  });

  it("refuses a site nested 100,000 levels deep as invalid, in any format, never a RangeError", () => {
    const deep = [nested(100_000)];

    for (const formatVersion of [SITE_FORMAT_VERSION, OLDEST_SITE_FORMAT]) {
      const error = formatError(() => migrateSite(withContent(v27Site, deep, formatVersion)));
      expect(error.code).toBe("invalid");
    }
  });

  it("keeps what else went wrong as the cause of an invalid site", () => {
    // Code that throws while reading a file, here a key list that can't be read.
    const boom = new RangeError("boom");
    const unreadable = new Proxy(
      { formatVersion: SITE_FORMAT_VERSION },
      {
        ownKeys() {
          throw boom;
        },
      },
    );

    const error = formatError(() => migrateSite(unreadable));

    expect(error.code).toBe("invalid");
    expect(error.cause).toBe(boom);
  });

  it("opens a site nested as deeply as a page plausibly is", () => {
    const site = migrateSite(withContent(v27Site, [nested(40)], SITE_FORMAT_VERSION));

    expect(site.pages[site.homePageId]?.doc.content).toHaveLength(1);
  });

  it("refuses an invalid node inside a slot, at any depth", () => {
    const broken = { type: 5, props: null };
    const inSection = { type: "Section", props: { id: "s", content: [broken] } };
    const deeper = { type: "Section", props: { id: "t", content: [inSection] } };

    for (const content of [[inSection], [deeper]]) {
      const error = formatError(() =>
        migrateSite(withContent(v27Site, content, SITE_FORMAT_VERSION)),
      );
      expect(error.code).toBe("invalid");
    }
    // A plain list of values that aren't nodes is no slot: it stays the component's to check,
    // even when an item has a field called `type` (a social link's network, a plan's kind).
    const lists = [
      { type: "Faq", props: { id: "f", items: [{ id: "q1", question: "Open?" }] } },
      {
        type: "Plans",
        props: {
          id: "p",
          items: [
            { id: "a", type: "x" },
            { id: "b", type: 5 },
          ],
        },
      },
    ];
    expect(() => migrateSite(withContent(v27Site, lists, SITE_FORMAT_VERSION))).not.toThrow();
  });
});

// Down and up (standards §5): a site of the current format, taken back to an older one by hand-
// written inverses of each step, migrates up to the same site. The inverses only go where each
// step's input could be. Only the steps from the floor remain (5.53).

type Raw = Record<string, unknown> & { formatVersion: number };
/** Each step's inverse, keyed by the version it goes down *to*. */
const DOWN: Readonly<Record<number, (site: Raw) => Raw>> = {
  // 25 → 24: a theme had no Animations; the sites below have none.
  24: (site) => ({ ...site, formatVersion: 24 }),
  // 26 → 25: a site had no components of its own; the sites below have none.
  25: ({ components: _, ...site }) => ({ ...site, formatVersion: 25 }),
  // 27 → 26: a Features section had no Rows; the sites below have none.
  26: (site) => ({ ...site, formatVersion: 26 }),
  // 28 → 27: Testimonials had two layouts fewer; the sites below have neither.
  27: (site) => ({ ...site, formatVersion: 27 }),
  // 29 → 28: a list's items had no pictures, links or rich text; the sites below have no components.
  28: (site) => ({ ...site, formatVersion: 28 }),
  // 30 → 29: no business was a new app or product; the sites below aren't.
  29: (site) => ({ ...site, formatVersion: 29 }),
  // 31 → 30: a Gallery had no Row; the sites below have none.
  30: (site) => ({ ...site, formatVersion: 30 }),
  // 33 → 32: no Tags, turns, tilts or Hard shadow; the sites below have none.
  32: (site) => ({ ...site, formatVersion: 32 }),
  // 32 → 31: Logos had no Strip; the sites below have none.
  31: (site) => ({ ...site, formatVersion: 31 }),
};

/** `site` taken down to format `version`. */
function downTo(site: SiteDoc, version: number): Raw {
  let raw = JSON.parse(JSON.stringify(site)) as Raw;
  for (let to = SITE_FORMAT_VERSION - 1; to >= version; to--) {
    const step = DOWN[to];
    if (step === undefined) throw new Error(`No inverse to format ${to}`);
    raw = step(raw);
  }
  return raw;
}

/**
 * Sites a format 24 file could have become: any current site whose theme sets no Animations, with
 * no components of its own.
 */
const migratableSite = siteDocArbitrary.map((site): SiteDoc => {
  const { animations: _, ...theme } = site.theme;
  return { ...site, theme, components: {} };
});

describe("migrations, down and up (standards §5)", () => {
  // 200 generated sites take 7 to 14 s alone on the shared Windows machine, and took 41.5 s in a
  // full pnpm check:quick there (#2805, which looks for why): a timeout of its own, with room
  // above that, as the storage tests have.
  it(
    "brings a site taken down to any format from the floor back to the same site",
    () => {
      fc.assert(
        fc.property(
          migratableSite,
          fc.integer({ min: OLDEST_SITE_FORMAT, max: SITE_FORMAT_VERSION }),
          (site, version) => {
            expect(migrateSite(downTo(site, version))).toEqual(site);
          },
        ),
        { numRuns: 200 },
      );
    },
    scaledTestTimeout(90_000),
  );
});
