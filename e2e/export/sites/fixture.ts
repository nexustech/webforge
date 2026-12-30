import { mkdtempSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  expandSharedCopies,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SharedSectionsDoc,
  type SiteSnapshot,
} from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { type FixtureSite, siteDir } from "./site.js";
import { THEMED_SITE, themed } from "./themed.js";

// The three-page fixture site, and its "Page not found" page, (with its photo and price list),
// exported through the real app: preload API, IPC, export utility process. The browser projects then
// open the result from disk. As in the app, the photo's and the document's bytes come from the open
// site's file; the renderer names them by hash. Its themed copy (`sites/themed.ts`) is exported in
// the same opening of the app, into its own folder: one launch, not two, while Windows' launches are
// watched (#2555, #2563; the coordinating session, 19 Dec 2026).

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
    trust: { trust(sessionId: string, pieces: readonly object[]): Promise<unknown> };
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
 * The fixture site: the sample site with its photo as the icon and, small beside the name, the
 * Header's logo (HF-1), the About page's share picture (3.4) and Images cut to shapes (3.19), a
 * "Page not found" page with the home page's Hero, its photo and links (F-ED-20, 3.5), and the About
 * page's old address kept working (#862).
 */
function fixtureSnapshot(): SiteSnapshot {
  const sample = withSharedSection(withShapedImages(withSectionBackground(sampleSite())));
  const notFound = {
    id: "lost",
    path: "404",
    title: "Page not found",
    hideFromNavigation: true,
    doc: { root: { props: {} }, content: sample.pages[0]?.doc.content.slice(0, 1) ?? [] },
  };
  return {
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
}

/** The fixture site, and its themed copy (`THEMED_SITE`), exported from the app. */
export const FIXTURE_SITE: FixtureSite = {
  title: "export the fixture site from the app",
  dir: siteDir("fixture"),
  build: (dir) => exportFromApp(fixtureSnapshot(), dir),
};

/** Exports `site` into `dir`, and its themed copy into its own folder, from the app. */
async function exportFromApp(site: SiteSnapshot, dir: string): Promise<void> {
  // Loaded only when the build runs, not when a spec imports this module for its folder: the
  // Firefox and WebKit job runs the specs in Playwright's container without the setup
  // (`--no-deps`), with no Electron to launch and no SQLite built for the store (#1983).
  const [{ launchDesktopApp }, { stubFileDialogs }, { ProjectStore }] = await Promise.all([
    import("../../app/launch.js"),
    import("../../app/sites.js"),
    import("@webforge/storage"),
  ]);
  const projectDir = mkdtempSync(join(tmpdir(), "webforge-e2e-fixture-"));
  const sitePath = join(projectDir, "Fixture.wforge");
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
    await stubFileDialogs(app, dir);
    await page.evaluate(
      async (texts) => {
        const { project, trust } = (window as unknown as ExportingWindow).webforge;
        const pieces = texts.map((text) => ({ kind: "site", text }));
        await trust.trust((await project.getCurrent())?.sessionId ?? "", pieces);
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

    // Again in a theme of its own, into its own folder, which the setup leaves to this build.
    rmSync(THEMED_SITE.dir, { recursive: true, force: true });
    await stubFileDialogs(app, THEMED_SITE.dir);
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
    await rm(projectDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
