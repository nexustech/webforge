import { mkdtempSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as setup } from "@playwright/test";
import {
  type CollectionId,
  DEFAULT_THEME,
  expandSharedCopies,
  type MediaId,
  type MenuItemId,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SharedSectionsDoc,
  type SiteSnapshot,
} from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { readTemplates } from "@webforge/templates/node";
import { sampleSite, withEntrancesOnly } from "@webforge/test-utils";
import { launchDesktopApp } from "../app/launch.js";
import { stubFileDialogs } from "../app/sites.js";
import { CARD_ROW_SECTIONS, sameHeightTitle } from "../card-rows.js";
import {
  ANIMATED_SITE_DIR,
  ANNOUNCEMENT_SITE_DIR,
  BLOG_SITE_DIR,
  CARD_ROWS_SITE_DIR,
  CHECK_TEMPLATES,
  CONTACT_BUTTONS_SITE_DIR,
  EXPORTED_SITE_DIR,
  HERO_HEIGHT_SITE_DIR,
  HERO_OVERLAY_SITE_DIR,
  HIDING_HEADER_SITE_DIR,
  JOINED_SITE_DIR,
  LOGO_ON_DARK_SITE_DIR,
  NO_BANNER_SITE_DIR,
  TEMPLATES_DIR,
  THEMED_SITE_DIR,
} from "./exported-site.js";
import { exportSnapshot, exportTemplate } from "./template-export.js";

type ExportRequest = {
  snapshot: SiteSnapshot;
  media: { id: string; name: string; mimeType: string; hash: string; alt: string }[];
  documents: { id: string; name: string; mimeType: string; hash: string }[];
  choices: { format: "folder"; minify: false; developerFiles: false; askWebAddress: true };
  output: { minify: false; developerFiles: false };
};
type ExportingWindow = {
  webforge: {
    project: { getCurrent(): Promise<{ sessionId: string } | null> };
    site: {
      export(sessionId: string, request: ExportRequest, operationId: string): Promise<unknown>;
    };
    trust: { trust(sessionId: string, texts: readonly string[]): Promise<unknown> };
  };
};

/** Exports `request` as the page does: for the opening of the site it was loaded for (#663). */
const exportFromPage = async (request: ExportRequest) => {
  const { webforge } = window as unknown as ExportingWindow;
  const current = await webforge.project.getCurrent();
  return webforge.site.export(current?.sessionId ?? "", request, crypto.randomUUID());
};

/**
 * The fixture's own code: Settings' Script, Head and End of page, and each Custom Code element's.
 * Main builds it only once the owner trusts it (#649), as *Keep the code* does.
 */
function codeOf(site: SiteSnapshot): string[] {
  const texts = [site.code?.js ?? "", site.code?.head ?? "", site.code?.bodyEnd ?? ""];
  JSON.stringify(site, (_key, value: unknown) => {
    const node = value as { type?: unknown; props?: { code?: unknown } } | null;
    if (node?.type === "CustomCode" && typeof node.props?.code === "string") {
      texts.push(node.props.code);
    }
    return value;
  });
  return texts.filter((text) => text.trim() !== "");
}

// Exports the three-page fixture site, and its "Page not found" page, (with its photo and price list)
// through the real app: preload API, IPC, export utility process. The browser projects then open
// the result from disk. As in the app, the photo's and the document's bytes come from the open
// site's file; the renderer names them by hash.
/** `site` with its photo behind the About page's Text section, under a strong overlay (2.26). */
function withSectionBackground(site: SiteSnapshot): SiteSnapshot {
  return {
    ...site,
    pages: site.pages.map((page) =>
      page.path !== "about"
        ? page
        : {
            ...page,
            doc: {
              ...page.doc,
              content: page.doc.content.map((node) =>
                node.props.id === "story"
                  ? {
                      ...node,
                      props: {
                        ...node.props,
                        backgroundImage: { mediaId: "hero-photo" },
                        overlay: "80",
                      },
                    }
                  : node,
              ),
            },
          },
    ),
  };
}

/**
 * `site` with two Images of its photo cut to shapes (3.19) on the About page, side by side: a
 * Medium one in a Portrait frame, which opens larger when clicked (3.20), and a Small one at a
 * Large set height.
 */
function withShapedImages(site: SiteSnapshot): SiteSnapshot {
  const image = (id: string, props: Record<string, unknown>): NodeDoc => ({
    type: "Column",
    props: { id: `${id}-column`, content: [{ type: "Image", props: { id, ...props } }] },
  });
  const shapes: NodeDoc = {
    type: "Section",
    props: {
      id: "shapes",
      advanced: { anchorId: "shapes" },
      content: [
        {
          type: "Columns",
          props: {
            id: "shapes-columns",
            columns: [
              image("portrait-image", {
                image: { mediaId: "hero-photo", alt: "Hills in a portrait frame" },
                width: "medium",
                shape: "portrait",
                caption: "Our fields",
                enlarge: true,
              }),
              image("tall-image", {
                image: { mediaId: "hero-photo", alt: "Hills at a set height" },
                width: "small",
                shape: "height",
                height: "large",
                caption: "The lane",
                // A second Image that opens larger: the page's two share one lightbox (#646).
                enlarge: true,
              }),
            ],
          },
        },
      ],
    },
  };
  return {
    ...site,
    pages: site.pages.map((page) =>
      page.path !== "about"
        ? page
        : { ...page, doc: { ...page.doc, content: [...page.doc.content, shapes] } },
    ),
  };
}

/** The fixture's shared section (F-ED-23): opening hours, with an anchor a link goes to. */
const HOURS = "hours" as SharedSectionId;
const SHARED_SECTIONS: SharedSectionsDoc = {
  [HOURS]: {
    id: HOURS,
    name: "Opening hours",
    section: {
      type: "Section",
      props: {
        id: "hours-section",
        advanced: { anchorId: "opening-hours" },
        content: [
          {
            type: "Text",
            props: { id: "hours-text", text: "<p>Open Tuesday to Saturday, 7am to 3pm.</p>" },
          },
        ],
      },
    },
  },
};

/**
 * `site` with the shared section placed on two pages (3.10), as linked copies the editor expands
 * on its way to the export (`siteToSnapshot`): the home page and the About page show the same
 * section, each with its anchor.
 */
function withSharedSection(site: SiteSnapshot): SiteSnapshot {
  const copy = (id: string): NodeDoc => ({
    type: SHARED_COPY_TYPE,
    props: { id, sharedSectionId: HOURS },
  });
  return {
    ...site,
    pages: site.pages.map((page) =>
      page.path === "index" || page.path === "about"
        ? {
            ...page,
            doc: {
              ...page.doc,
              content: expandSharedCopies(
                [...page.doc.content, copy(`hours-on-${page.path}`)],
                SHARED_SECTIONS,
              ),
            },
          }
        : page,
    ),
  };
}

/**
 * `site` in a theme of its own (#423): square, large, outline buttons, strong shadows and links
 * underlined only on hover, with running text that has a link in it and a Button set to Filled on the
 * home page; Google Analytics with its consent banner (3.8); and Web3Forms with the web address,
 * so its forms send visitors to a thank-you page (3.7); and code of its own (3.9).
 */
function themed(site: SiteSnapshot): SiteSnapshot {
  const [home, ...rest] = site.pages;
  if (home === undefined) throw new Error("The fixture site has no pages");
  const linked: NodeDoc = {
    type: "Text",
    props: { id: "linked", text: '<p>Read <a href="about.html">our story</a>.</p>' },
  };
  // A Reversed section with a link in its text: the link takes the inverse main colour.
  const reversed: NodeDoc = {
    type: "Section",
    props: {
      id: "reversed",
      colors: "inverse",
      content: [
        {
          type: "Text",
          props: { id: "reversed-text", text: '<p>See <a href="about.html">our menu</a>.</p>' },
        },
      ],
    },
  };
  // A Button the person set to Filled: the theme's outline style never reaches it (PH2-14).
  const filled: NodeDoc = {
    type: "Button",
    props: {
      id: "filled",
      label: "Call us",
      link: "tel:+441234567890",
      style: "primary",
      size: "medium",
    },
  };
  return {
    ...site,
    theme: {
      ...DEFAULT_THEME,
      preset: "outline",
      buttons: { shape: "square", size: "l", style: "outline" },
      shadow: "strong",
      links: { underline: "hover" },
    },
    // Google Analytics behind its consent banner (3.8): consent.spec.ts opens it from disk.
    analytics: { measurementId: "G-ABC123DEF4", consentBanner: true },
    // Web3Forms, which sends a visitor to the site's thank-you page, and the web address it needs
    // to (3.7): forms.spec.ts opens them from disk.
    formService: { kind: "web3forms", accessKey: "0f8fad5b-d9cb-469f-a165-70867728950e" },
    settings: { ...site.settings, "address.url": "https://rosas-bakery.example" },
    // The site's own code (3.9): site-code.spec.ts checks each part runs from disk. The note's
    // classes are single-quoted, and `tracking-widest` is used nowhere else.
    code: {
      css: "#own-note {\n  outline: 3px solid rgb(255, 0, 0);\n}",
      js: 'function ownGreeting() {\n  return "Hello";\n}\ndocument.documentElement.dataset.ownScript = "ran";',
      head: '<meta name="own-head" content="yes">',
      bodyEnd: "<p id='own-note' class='tracking-widest'>Thanks for visiting</p>",
    },
    pages: [
      {
        ...home,
        doc: {
          ...home.doc,
          // The Hero with a second button (HH-5): beside the theme's outlined buttons, a text link.
          content: [
            ...home.doc.content.map((node) =>
              node.type === "Hero"
                ? {
                    ...node,
                    props: {
                      ...node.props,
                      secondButtonLabel: "Book a table",
                      secondButtonLink: { kind: "url", href: "https://example.com/book" },
                    },
                  }
                : node,
            ),
            linked,
            filled,
            reversed,
          ],
        },
      },
      ...rest,
    ],
  };
}

setup("export the fixture site from the app", async () => {
  rmSync(EXPORTED_SITE_DIR, { recursive: true, force: true });
  // With its photo as the icon and, small beside the name, the Header's logo (HF-1), the About
  // page's share picture (3.4) and Images cut to shapes
  // (3.19), a "Page not found" page with the home page's Hero, its photo and links (F-ED-20,
  // 3.5), and the About page's old address kept working (#862).
  const sample = withSharedSection(withShapedImages(withSectionBackground(sampleSite())));
  const notFound = {
    id: "lost",
    path: "404",
    title: "Page not found",
    hideFromNavigation: true,
    doc: { root: { props: {} }, content: sample.pages[0]?.doc.content.slice(0, 1) ?? [] },
  };
  const site = {
    ...sample,
    icon: "hero-photo",
    logo: "hero-photo",
    layout: {
      ...sample.layout,
      header: sample.layout.header.map((node) =>
        node.type === "Header"
          ? { ...node, props: { ...node.props, logoPlace: "beside", logoSize: "small" } }
          : node,
      ),
    },
    redirects: [{ from: "our-story.html", to: "about" }],
    pages: [
      ...sample.pages.map((page) =>
        page.path === "about" ? { ...page, shareImage: "hero-photo" } : page,
      ),
      notFound,
    ],
  };
  const dir = mkdtempSync(join(tmpdir(), "webforge-e2e-fixture-"));
  const sitePath = join(dir, "Fixture.wforge");
  const store = ProjectStore.create(sitePath, { name: "Fixture" });
  /** The fixture's own bytes: sampleSite carries every file's. */
  const bytes = (item: { readonly data?: Uint8Array | undefined }) => {
    if (item.data === undefined) throw new Error("The fixture site has a file without bytes");
    return item.data;
  };
  const media = site.media.map((item) => ({
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    alt: item.alt ?? "",
    hash: store.putAsset({
      mediaId: item.id,
      data: bytes(item),
      mime: item.mimeType,
      originalName: `${item.name}.jpg`,
    }).hash,
  }));
  const documents = (site.documents ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    hash: store.putAsset({
      mediaId: item.id,
      data: bytes(item),
      mime: item.mimeType,
      originalName: `${item.name}.pdf`,
    }).hash,
  }));
  store.close();

  // A readable folder, as an export is unless the person chooses otherwise (3.3).
  const choices = {
    format: "folder",
    minify: false,
    developerFiles: false,
    askWebAddress: true,
  } as const;
  const output = { minify: false, developerFiles: false } as const;
  const app = await launchDesktopApp({ args: [sitePath] });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await stubFileDialogs(app, EXPORTED_SITE_DIR);
    await page.evaluate(
      async (texts) => {
        const { project, trust } = (window as unknown as ExportingWindow).webforge;
        await trust.trust((await project.getCurrent())?.sessionId ?? "", texts);
      },
      [...codeOf(site), ...codeOf(themed(site))],
    );

    const result = await page.evaluate(exportFromPage, {
      snapshot: { ...site, media: [], documents: [] },
      media,
      documents,
      choices,
      output,
    });

    // With "Page not found" (3.5). One warning: the fixture's second Newsletter has no form address,
    // on purpose (3.7).
    expect(result).toMatchObject({ status: "exported", pages: 4, warningCount: 1 });

    // Again in a theme of its own, into a folder inside the first.
    await stubFileDialogs(app, THEMED_SITE_DIR);
    const again = await page.evaluate(exportFromPage, {
      snapshot: { ...themed(site), media: [], documents: [] },
      media,
      documents,
      choices,
      output,
    });
    // With the thank-you page Web3Forms sends visitors to (3.7).
    expect(again).toMatchObject({ status: "exported", pages: 5, warningCount: 1 });
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

setup("export a site whose owner turned the consent banner off (#650)", async () => {
  const sample = sampleSite();
  const [home] = sample.pages;
  if (home === undefined) throw new Error("The fixture site has no pages");
  const heading: NodeDoc = { type: "Heading", props: { id: "welcome", text: "Welcome" } };
  rmSync(NO_BANNER_SITE_DIR, { recursive: true, force: true });
  // One page and no files, through the pipeline alone: only its analytics matter here.
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      pages: [{ ...home, doc: { root: { props: {} }, content: [heading] } }],
      analytics: { measurementId: "G-ABC123DEF4", consentBanner: false },
    },
    NO_BANNER_SITE_DIR,
  );
  expect(pages).toContain("index.html");
});

setup("export a site with an Announcement bar above the Header (6.4)", async () => {
  const sample = sampleSite();
  rmSync(ANNOUNCEMENT_SITE_DIR, { recursive: true, force: true });
  // Its pages without their files, through the pipeline alone: only the bar matters here. Its last
  // day is far off, so it shows until a test sets the clock past it.
  const bar: NodeDoc = {
    type: "AnnouncementBar",
    props: {
      id: "news",
      text: "Closed 24–26 December",
      lastDay: "2099-12-31",
      padding: { top: "none", bottom: "none" },
      contentWidth: "full",
    },
  };
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      layout: { ...sample.layout, header: [bar, ...sample.layout.header] },
    },
    ANNOUNCEMENT_SITE_DIR,
  );
  expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
});

setup("export a site whose Header joins each page's first section (HH-1)", async () => {
  const sample = sampleSite();
  rmSync(JOINED_SITE_DIR, { recursive: true, force: true });
  // Its pages without their files, through the pipeline alone: only the Header and the first
  // section matter here. The home page opens with a Hero whose text is over its picture, on
  // Neutral without it; the About page with its Hero beside its picture, on the second surface.
  const [header, ...rest] = sample.layout.header;
  if (header === undefined) throw new Error("No Header");
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      layout: {
        ...sample.layout,
        // An Announcement bar above it, which stays a solid band (6.4).
        header: [
          {
            type: "AnnouncementBar",
            props: { id: "news", text: "Closed 24–26 December", lastDay: "2099-12-31" },
          },
          { ...header, props: { ...header.props, background: "section" } },
          ...rest,
        ],
      },
      pages: sample.pages.map((page) =>
        page.path !== "index"
          ? page
          : {
              ...page,
              doc: {
                ...page.doc,
                content: page.doc.content.map((node) =>
                  node.type === "Hero"
                    ? { ...node, props: { ...node.props, variant: "background" } }
                    : node,
                ),
              },
            },
      ),
    },
    JOINED_SITE_DIR,
  );
  expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
});

setup(
  "export a site with a logo for dark backgrounds, its Header joined and sticky (HH-2)",
  async () => {
    const sample = sampleSite();
    rmSync(LOGO_ON_DARK_SITE_DIR, { recursive: true, force: true });
    // The home page opens with a Hero over its picture, under the Hero's dark overlay; the About page
    // with its Hero beside its picture, on the theme's light second surface. The two logos are the
    // fixture's photo under two names, so each has its own files.
    const [photo] = sample.media;
    const [header, ...rest] = sample.layout.header;
    if (photo === undefined || header === undefined) throw new Error("No photo or Header");
    const pages = await exportSnapshot(
      {
        ...sample,
        media: [
          { ...photo, id: "logo", name: "logo" },
          { ...photo, id: "logo-light", name: "logo-light" },
          photo,
        ],
        documents: [],
        logo: "logo",
        logoOnDark: "logo-light",
        layout: {
          ...sample.layout,
          header: [
            {
              ...header,
              props: {
                ...header.props,
                background: "section",
                sticky: true,
                scrollStyle: "shadow",
                logoPlace: "instead",
              },
            },
            ...rest,
          ],
        },
        pages: sample.pages.map((page) =>
          page.path !== "index"
            ? page
            : {
                ...page,
                doc: {
                  ...page.doc,
                  content: page.doc.content.map((node) =>
                    node.type === "Hero"
                      ? { ...node, props: { ...node.props, variant: "background" } }
                      : node,
                  ),
                },
              },
        ),
      },
      LOGO_ON_DARK_SITE_DIR,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
  },
);

setup(
  "export a page of Heroes over a picture, with their Overlay, text place and buttons (HH-3, HH-5, HH-6)",
  async () => {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no pages");
    rmSync(HERO_OVERLAY_SITE_DIR, { recursive: true, force: true });
    // One page and no files, through the pipeline alone: the overlays and the text over them, in the
    // stylesheet the export makes for them, are what matter here.
    const hero = (
      id: string,
      overlay: string,
      overlayColor: string,
      more: Record<string, unknown> = {},
    ): NodeDoc => ({
      type: "Hero",
      props: {
        id,
        title: `Hero ${id}`,
        text: "Fresh bread.",
        variant: "background",
        overlay,
        overlayColor,
        ...more,
      },
    });
    const pages = await exportSnapshot(
      {
        ...sample,
        media: [],
        documents: [],
        pages: [
          {
            ...home,
            doc: {
              root: { props: {} },
              // Chosen: Medium in the page's colour. Saved before HH-3: Neutral at 70% (format 21).
              // Then one with its text at the bottom, on the left (HH-6).
              content: [
                hero("chosen", "40", "base"),
                hero("before", "70", "neutral"),
                hero("bottom", "60", "neutral", { textPlace: "bottom", alignment: "left" }),
                // Two buttons on the picture, each with its link (HH-5).
                hero("two", "60", "neutral", {
                  buttonLabel: "See the menu",
                  buttonLink: { kind: "url", href: "https://example.com/menu" },
                  secondButtonLabel: "Book a table",
                  secondButtonLink: { kind: "url", href: "https://example.com/book" },
                }),
                // Centred, its text Narrow, then Wide at Content width Wide and Full (#1631).
                ...[
                  ["narrow", "wide"],
                  ["wide", "wide"],
                  ["wide", "full"],
                ].map(([textWidth, contentWidth]) =>
                  hero(`text-${textWidth}-${contentWidth}`, "60", "neutral", {
                    variant: "centred",
                    textWidth,
                    contentWidth,
                    text: "Sourdough, cakes and pastries from our oven to your table, baked fresh before the doors open every morning, with coffee from the roaster down the road and bread to take home.",
                  }),
                ),
                // On the left behind its picture, Narrow at Content width Wide, then Wide at Full
                // (#1658): the text at the row's left edge.
                ...[
                  ["narrow", "wide"],
                  ["wide", "full"],
                ].map(([textWidth, contentWidth]) =>
                  hero(`left-${textWidth}-${contentWidth}`, "60", "neutral", {
                    alignment: "left",
                    textWidth,
                    contentWidth,
                    text: "Sourdough, cakes and pastries from our oven to your table, baked fresh before the doors open every morning, with coffee from the roaster down the road and bread to take home.",
                  }),
                ),
              ],
            },
          },
        ],
      },
      HERO_OVERLAY_SITE_DIR,
    );
    expect(pages).toContain("index.html");
  },
);

setup(
  "export a page opening with a Whole screen Hero, under the Header and joined, with a bar above (HH-4, #1489)",
  async () => {
    const sample = sampleSite();
    const [home] = sample.pages;
    const [header, ...rest] = sample.layout.header;
    if (home === undefined || header === undefined) throw new Error("The fixture site has no home");
    rmSync(HERO_HEIGHT_SITE_DIR, { recursive: true, force: true });
    // One page and no files, through the pipeline alone: the Hero's height under the Header is what
    // matters here, with its own band and joined to it (HH-1), and a section after it.
    const content: NodeDoc[] = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Baked fresh every morning",
          text: "Sourdough, cakes and pastries.",
          variant: "background",
          height: "screen",
        },
      },
      {
        type: "TextSection",
        props: { id: "story", title: "Our story", text: "<p>Since 1998.</p>" },
      },
    ];
    // An Announcement bar above the Header (#1489), shown or past its last day.
    const bar = (lastDay = ""): NodeDoc => ({
      type: "AnnouncementBar",
      // Thin, as the Add panel adds it.
      props: {
        id: "bar",
        text: "Closed 24–26 December",
        lastDay,
        padding: { top: "none", bottom: "none" },
        contentWidth: "full",
      },
    });
    // Each folder: the bar above the Header, if any, and the Header's own props.
    const variants: readonly (readonly [string, NodeDoc[], Record<string, unknown>])[] = [
      ["own", [], { background: "own" }],
      ["joined", [], { background: "section" }],
      ["own-bar", [bar()], { background: "own" }],
      ["joined-bar", [bar()], { background: "section" }],
      ["own-past", [bar("2000-01-01")], { background: "own" }],
      ["bar-only", [bar()], { hidden: true }],
      ["shrink-bar", [bar()], { background: "own", sticky: true, scrollStyle: "shrink" }],
    ];
    for (const [folder, above, props] of variants) {
      const pages = await exportSnapshot(
        {
          ...sample,
          media: [],
          documents: [],
          layout: {
            ...sample.layout,
            header: [...above, { ...header, props: { ...header.props, ...props } }, ...rest],
          },
          pages: [{ ...home, doc: { root: { props: {} }, content } }],
        },
        join(HERO_HEIGHT_SITE_DIR, folder),
      );
      expect(pages).toContain("index.html");
    }
  },
);

setup("export a page of every section with cards in rows (#1372, #1511)", async () => {
  const sample = sampleSite();
  const [home] = sample.pages;
  if (home === undefined) throw new Error("The fixture site has no home");
  rmSync(CARD_ROWS_SITE_DIR, { recursive: true, force: true });
  // One page and no files, through the pipeline alone: only the rows of cards matter here.
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      pages: [{ ...home, doc: { root: { props: {} }, content: [...CARD_ROW_SECTIONS] } }],
    },
    CARD_ROWS_SITE_DIR,
  );
  expect(pages).toContain("index.html");
});

setup("export a site whose Header hides on the way down (HH-7)", async () => {
  const sample = sampleSite();
  rmSync(HIDING_HEADER_SITE_DIR, { recursive: true, force: true });
  // Its pages without their files, through the pipeline alone: only the Header matters here.
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      layout: {
        ...sample.layout,
        header: sample.layout.header.map((node) =>
          node.type === "Header"
            ? { ...node, props: { ...node.props, sticky: true, scrollStyle: "hide" } }
            : node,
        ),
      },
    },
    HIDING_HEADER_SITE_DIR,
  );
  expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
});

setup("export a site whose theme moves its sections in (5.44, MO-1)", async () => {
  const sample = sampleSite();
  rmSync(ANIMATED_SITE_DIR, { recursive: true, force: true });
  // No entrance of its own anywhere, so only the theme's moves a section; the page's own "Fresh
  // every day" Section is set to None.
  const still = { fresh: "none" };
  // After the home page's own sections, seven cards of Features and Pricing's plans, which Lively
  // brings in one after another (5.45).
  const staggered = CARD_ROW_SECTIONS.filter(
    (node) => node.props.title === sameHeightTitle(7) || node.type === "Pricing",
  );
  const homeId = sample.pages[0]?.id;
  const withCards = sample.pages.map((page) =>
    page.id === homeId
      ? { ...page, doc: { ...page.doc, content: [...page.doc.content, ...staggered] } }
      : page,
  );
  // Its pages without their files, through the pipeline alone: only the sections matter here.
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      pages: withEntrancesOnly(withCards, still),
      layout: withEntrancesOnly(sample.layout, still),
      theme: { ...sample.theme, animations: "lively" },
    },
    ANIMATED_SITE_DIR,
  );
  expect(pages).toContain("index.html");
});

setup("export a site with Contact buttons after the Footer (6.16d)", async () => {
  const sample = sampleSite();
  rmSync(CONTACT_BUTTONS_SITE_DIR, { recursive: true, force: true });
  // Its pages without their files, through the pipeline alone: only the buttons and the Footer's
  // last link, Cookie settings with the banner on (#539), matter here.
  const buttons: NodeDoc = {
    type: "ContactButtons",
    props: {
      id: "contact-buttons",
      call: true,
      phone: "01632 960123",
      whatsapp: false,
      whatsappNumber: "",
      email: true,
      emailAddress: "hello@example.com",
      padding: { top: "none", bottom: "none" },
      contentWidth: "full",
    },
  };
  const pages = await exportSnapshot(
    {
      ...sample,
      media: [],
      documents: [],
      layout: { ...sample.layout, footer: [...sample.layout.footer, buttons] },
      analytics: { measurementId: "G-ABC123DEF4", consentBanner: true },
    },
    CONTACT_BUTTONS_SITE_DIR,
  );
  expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
});

setup("export a site with a Blog's post, its own pages and its feed (6.10a, 6.10b)", async () => {
  const sample = sampleSite();
  rmSync(BLOG_SITE_DIR, { recursive: true, force: true });
  // A post as siteToSnapshot gives it: the Blog's design around its own text, its fields'
  // values, in the Blog's folder; the sample's menu doesn't list it. With a web address, so the
  // Blog's feed is written, and the Blog's posts, so its own pages are (6.10b).
  const values = {
    title: { kind: "text", text: "Spring opening" },
    date: { kind: "date", date: "2026-11-10" },
    summary: { kind: "text", text: "Doors open at nine." },
    picture: { kind: "image", mediaId: "hero-photo" as MediaId },
    tags: { kind: "tags", tags: [{ name: "Opening times", path: "blog/tag/opening-times" }] },
  } as const;
  const element = (type: string, id: string, props: Record<string, unknown>): NodeDoc => ({
    type,
    props: { id, ...props },
  });
  const section = (id: string, content: NodeDoc[]) =>
    element("Section", id, { contentWidth: "narrow", content });
  const pages = await exportSnapshot(
    {
      ...sample,
      documents: [],
      settings: { ...sample.settings, "address.url": "https://rosas.example" },
      // The menu links to the Blog's own page (#940).
      menu: {
        follows: "custom",
        items: [
          ...(sample.menu?.items ?? []),
          {
            id: "menu-blog" as MenuItemId,
            kind: "link",
            label: "News",
            link: { kind: "list", collectionId: "blog" as CollectionId },
            hidden: false,
          },
        ],
      },
      collections: [
        {
          id: "blog",
          name: "Blog",
          folder: "blog",
          items: [{ pageId: "spring", path: "blog/spring-opening", values }],
        },
      ],
      pages: [
        ...sample.pages,
        {
          id: "spring",
          path: "blog/spring-opening",
          title: "Spring opening",
          shareImage: "hero-photo",
          item: { values },
          doc: {
            root: { props: {} },
            content: [
              section("post-top", [
                element("Heading", "post-title", {
                  text: "Post title",
                  size: "large",
                  bindings: { text: "item.title" },
                }),
                element("Text", "post-date", {
                  text: "<p>Date</p>",
                  bindings: { text: "item.date" },
                }),
                element("Image", "post-picture", { bindings: { image: "item.picture" } }),
              ]),
              section("post-body", [
                element("Text", "post-text", { text: "<p>We open on Saturday.</p>" }),
              ]),
              section("post-end", [
                element("PostTags", "post-tags", {}),
                element("ShareButtons", "post-share", {}),
                element("Button", "post-home", {
                  label: "Back to Home",
                  link: { kind: "page", pageId: sample.pages[0]?.id ?? "" },
                }),
              ]),
            ],
          },
        },
      ],
    },
    BLOG_SITE_DIR,
  );
  expect(pages).toEqual(
    expect.arrayContaining([
      "blog/spring-opening.html",
      "blog/index.html",
      "blog/tag/opening-times.html",
    ]),
  );
});

setup("export every template, as a site made from it starts (3.10)", async () => {
  setup.skip(!CHECK_TEMPLATES, "Nothing the templates are made from has changed");
  const folders = readTemplates();
  // Each template's photos are encoded in each size and format: up to a minute apiece on a loaded
  // CI runner.
  setup.setTimeout(folders.length * 60_000);
  rmSync(TEMPLATES_DIR, { recursive: true, force: true });
  for (const folder of folders) {
    const pages = await exportTemplate(folder, join(TEMPLATES_DIR, folder.template.id));
    expect(pages, folder.template.id).toContain("index.html");
  }
});
