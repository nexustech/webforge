import { join } from "node:path";
import { DEFAULT_THEME, type SiteDoc } from "@webforge/model";
import type { FileIdentity, ProjectStore } from "@webforge/storage";
import { BLANK_TEMPLATE_ID, siteFromTemplate, type TemplateId } from "@webforge/templates";
import { readTemplate, type TemplateFolder } from "@webforge/templates/node";
import { themePreset } from "@webforge/themes";
import type { App } from "electron";
import type { NewSiteRequest } from "../shared/ipc/project.js";
import { SITE_LANGUAGES } from "../shared/site-languages.js";
import type {
  BuildSiteOutcome,
  PreparedImport,
  PrepareOutcome,
} from "../shared/storage-writer-protocol.js";
import { e2eValue } from "./e2e-hooks.js";
import { logFailure } from "./log.js";
import type { Placed, SessionStores } from "./session-stores.js";
import { recordSteps, timeStep, timeStepLater } from "./step-timings.js";
import type { StorageWriter } from "./storage-writer.js";

/**
 * What makes a new site's content, and its name (2.14a):
 * - `build`: New Site. The storage writer builds the whole file at the site's path, off the main
 *   thread, and main only opens it (#2614, ADR 0029).
 * - `fill`: a site's ZIP and a version opened as a new site. Main fills a staged file, under a
 *   temporary name beside the path (#1870); #2751 asks whether the writer may build these too.
 */
export type NewSiteFill =
  | {
      readonly name: string;
      /** Makes the file at `path`, whole, and answers which file it is (#3162). */
      readonly build: (writer: NewSiteWriter, path: string) => Promise<FileIdentity>;
    }
  | { readonly name: string; readonly fill: (target: NewSiteTarget) => Promise<void> };

/** Reads the shipped template `id`, or throws when it is missing or doesn't pass its schemas. */
export type TemplateReader = (id: TemplateId) => TemplateFolder;

/**
 * Reads templates one at a time from `dir`, the folder the app ships them in: New Site reads only
 * the template it makes, so a damaged one never stops another, Blank included (2.15c).
 */
export const shippedTemplateReader =
  (dir: string): TemplateReader =>
  (id) =>
    readTemplate(id, dir);

/** One of several prepared imports stored at once, and the Media item it's the asset of. */
type ImportItem = {
  readonly prepared: PreparedImport;
  readonly mediaId: string;
  readonly originalName: string;
};

/** How New Site has the storage writer make the new site's file: {@link newSiteWriter}. */
export type NewSiteWriter = {
  /** Reads, checks and hashes the file at `path`, off the main thread, without writing. */
  readonly prepare: (fileName: string, path: string) => Promise<PrepareOutcome>;
  /**
   * Builds the new site's file at `sitePath` whole: its prepared images as Media items' assets,
   * and `site` (#2614). Each prepared image is used up, built or not.
   */
  readonly build: (
    sitePath: string,
    name: string,
    site: SiteDoc,
    items: readonly ImportItem[],
  ) => Promise<BuildSiteOutcome>;
  /** Forgets a prepared file that goes no further. */
  readonly discard: (prepared: PreparedImport) => void;
};

/** The new site's file as a site's ZIP, or a version, fills it before it opens (#1870). */
type NewSiteTarget = { readonly store: ProjectStore };

/**
 * How New Site has `writer` make the new site's file, off the main thread as imports are (R13b,
 * ADR 0029). No gate: the file isn't the open site's, and nothing else has it open.
 */
export function newSiteWriter(writer: Pick<StorageWriter, "ask" | "discard">): NewSiteWriter {
  return {
    prepare: (fileName, path) => writer.ask("prepare", { fileName, source: { path } }),
    build: (sitePath, name, site, items) =>
      writer.ask("build-site", {
        sitePath,
        name,
        site,
        items: items.map(({ prepared, mediaId, originalName }) => ({
          prepared: prepared.token,
          mediaId,
          originalName,
        })),
      }),
    discard: (prepared) => writer.discard(prepared),
  };
}

/**
 * A new site's file at `path`, made as `newSite` says, if it says, and opened:
 * - **built** by the storage writer (New Site), which moves it over `path` only once whole, then
 *   opened here ("check the new file"), the one step on main, a read as every opening's is;
 * - **filled** on main (a site's ZIP, a version opened as a new site), under a temporary name
 *   beside `path`, then moved over it (#1870).
 *
 * Either way a file at `path` is replaced only by a whole new site: one that fails (a damaged
 * template image, a full disk) or a crash leaves it as it was, and the temporary file goes. `placed`
 * is told which file the new site's is once it's at `path`, which it then may still not open from (#3162).
 */
export async function newSiteStore(
  stores: Pick<SessionStores, "openStore" | "createStore" | "stageStore">,
  writer: StorageWriter,
  path: string,
  name: string,
  newSite: NewSiteFill | undefined,
  placed: Placed,
): Promise<ProjectStore> {
  if (newSite === undefined) return stores.createStore(path, name, placed);
  if ("build" in newSite) {
    placed(await newSite.build(newSiteWriter(writer), path));
    return timeStep("check the new file", () => stores.openStore(path));
  }
  const staged = stores.stageStore(path, name, placed);
  try {
    await newSite.fill({ store: staged.store });
    return staged.place();
  } catch (error) {
    try {
      staged.discard();
    } catch (discardError) {
      // The fill's own error is the one to report.
      logFailure("Webforge could not remove a new site it couldn't make", discardError);
    }
    throw error;
  }
}

/**
 * The computer's country (`GB`), as it writes times and dates: Windows' regional format, macOS's
 * region. Empty when the computer doesn't say. The E2E tests give one, or a site they make would
 * differ from one computer to the next.
 */
export const computerCountry = (
  app: Pick<App, "getLocaleCountryCode">,
  given: string | undefined = e2eValue("country"),
): string => given ?? app.getLocaleCountryCode();

/**
 * The language a new site starts in (#3092): its template's, of the computer's country, so a site
 * made in the UK writes 17:30 and 29 December 2026 where plain `en` writes them as Americans do.
 * The template's own when it names a region, or when Site Settings doesn't offer that country's.
 *
 * The country alone, never the languages the person reads: a site's language also tells search
 * engines which country its address is in, and how to find its postcode (`postal-address.ts`). A
 * computer in Germany that lists British English second would put a Berlin business in the UK.
 */
export function newSiteLanguage(language: string, country: string): string {
  const regional = SITE_LANGUAGES.find((offered) => offered === `${language}-${country}`);
  // On purpose: plain `en` writes times and dates as `en-US` does, and says no country. Many
  // computers outside America are set to the United States, and no country beats a wrong one.
  return regional === undefined || regional === "en-US" ? language : regional;
}

/**
 * Makes the site New Site asked for at `path` (2.14a, F-SITE-1): the template's pages, Header and
 * Footer, menu and settings, with its images as Media assets, or the Blank template's without one
 * (2.15c). Named as typed, in the chosen theme preset (the default theme for a preset this build
 * doesn't have), in the language the person chose (#3150), or else the template's as the computer's
 * `country` writes it ({@link newSiteLanguage}).
 *
 * Nothing of it is written on the main thread (#2614): each image is read, checked and hashed by
 * the storage writer, then the writer builds the whole file, images and site, in one transaction
 * with one flush, and moves it into place.
 */
export async function makeNewSite(
  writer: NewSiteWriter,
  path: string,
  request: NewSiteRequest,
  template: TemplateReader,
  country: string,
): Promise<FileIdentity> {
  // The quick start's own colours on the preset (3.11b), or the preset as it is.
  const theme = request.themeTokens ?? themePreset(request.theme) ?? DEFAULT_THEME;
  const folder = template(request.template ?? BLANK_TEMPLATE_ID);
  // Made before any image is prepared, so a template that can't become a site leaves nothing
  // held in the writer.
  const site = siteFromTemplate(folder.template, folder.images, {
    name: request.name,
    theme,
    ...(request.business === undefined ? {} : { business: request.business }),
    ...(request.pages === undefined ? {} : { pages: request.pages }),
  });
  const { general } = site.settings;
  general.language = request.language ?? newSiteLanguage(general.language, country);
  // The site's first style brief (AS-1, 5.54), which the person sees and changes in Site Settings:
  // the one an AI app's brief gave (#2773), or the quick start's *Tell us about your business*,
  // sent only with the assistant on. The quick start never sends both; the one named for it wins.
  const styleBrief = request.styleBrief ?? request.about;
  if (styleBrief !== undefined) general.styleBrief = styleBrief;
  const items = await prepareImages(writer, folder);
  const built = await writer.build(path, request.name, site, items);
  // A build that fails throws with the writer's error code, so the log says what it said when
  // main built the file; one that succeeds records the steps it timed (#1560), under their names.
  if (built.status !== "built") {
    // A request the thread refused never took its images: let them go. One it took is gone
    // already, and discarding it does nothing.
    for (const item of items) writer.discard(item.prepared);
    throw new SiteBuildError(`Template ${folder.template.id}'s site couldn't be built`, built.code);
  }
  recordSteps(built.steps);
  return built.file;
}

/**
 * Reads, checks and hashes the template's images off the main thread (#1852). Every image must
 * hash as its manifest says, which the site's Media items name, before anything is written: a
 * shipped file that differs (re-encoded, or a stale copy) fails the site clearly instead of making
 * one whose photos are missing. An image prepared before one that fails is discarded.
 */
async function prepareImages(writer: NewSiteWriter, folder: TemplateFolder): Promise<ImportItem[]> {
  const { images } = folder;
  const items: ImportItem[] = [];
  try {
    for (const [index, image] of images.entries()) {
      // Numbered, never named, in the E2E tests' step times (#1560).
      const outcome = await timeStepLater(`prepare image ${index + 1} of ${images.length}`, () =>
        writer.prepare(image.file, join(folder.imagesDir, image.file)),
      );
      if (outcome.status === "prepared") {
        items.push({ prepared: outcome, mediaId: image.mediaId, originalName: image.file });
      }
      if (outcome.status !== "prepared" || outcome.hash !== image.hash) {
        const found = outcome.status === "prepared" ? "another hash" : outcome.status;
        throw new Error(
          `Template ${folder.template.id}'s image ${image.file} isn't as its manifest says (${found})`,
        );
      }
    }
    return items;
  } catch (error) {
    for (const item of items) writer.discard(item.prepared);
    throw error;
  }
}

/**
 * A new site's file the storage writer couldn't build, under the name and code of the error it
 * met there (`SqliteError SQLITE_FULL`, `Error ENOSPC`), so the log names it as it did when main
 * built the file. Never the error's message, which may hold a path.
 */
class SiteBuildError extends Error {
  readonly code: string | undefined;

  constructor(message: string, writerCode: string | undefined) {
    super(message);
    const [name, code] = (writerCode ?? "").split(" ");
    this.name = name === undefined || name === "" ? "SiteBuildError" : name;
    this.code = code;
  }
}
