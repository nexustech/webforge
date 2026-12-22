import { join } from "node:path";
import { DEFAULT_THEME } from "@webforge/model";
import type { ProjectStore } from "@webforge/storage";
import { BLANK_TEMPLATE_ID, siteFromTemplate, type TemplateId } from "@webforge/templates";
import { readTemplate, type TemplateFolder } from "@webforge/templates/node";
import { themePreset } from "@webforge/themes";
import type { NewSiteRequest } from "../shared/ipc/project.js";
import type {
  PreparedImport,
  PrepareOutcome,
  StoreOutcome,
} from "../shared/storage-writer-protocol.js";
import { logFailure } from "./log.js";
import type { SessionStores } from "./session-stores.js";
import { timeStep, timeStepLater } from "./step-timings.js";
import type { StorageWriter } from "./storage-writer.js";

/** What New Site makes of a new site (2.14a): its name, and what writes its content. */
export type NewSiteFill = {
  readonly name: string;
  readonly fill: (target: NewSiteTarget) => Promise<void>;
};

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
export type ImportItem = {
  readonly prepared: PreparedImport;
  readonly mediaId: string;
  readonly originalName: string;
};

/** How New Site puts files into the new site's file: {@link newSiteImporter}. */
export type NewSiteImports = {
  /** Reads, checks and hashes the file at `path`, off the main thread, without writing. */
  readonly prepare: (fileName: string, path: string) => Promise<PrepareOutcome>;
  /** Stores prepared files as Media items' assets, in one transaction, all or none (#1852). */
  readonly storeAll: (items: readonly ImportItem[]) => Promise<StoreOutcome>;
  /** Forgets a prepared file that goes no further. */
  readonly discard: (prepared: PreparedImport) => void;
};

/** The new site's file as New Site fills it, before it opens (2.14a). */
export type NewSiteTarget = NewSiteImports & { readonly store: ProjectStore };

/**
 * How New Site puts files into the new site's file at `sitePath`: through the storage writer, off
 * the main thread as imports are (R13b). No gate: the file isn't the open site's yet.
 */
export function newSiteImporter(
  writer: Pick<StorageWriter, "ask" | "discard">,
  sitePath: string,
): NewSiteImports {
  return {
    prepare: (fileName, path) => writer.ask("prepare", { fileName, source: { path } }),
    storeAll: (items) =>
      writer.ask("store-all", {
        sitePath,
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
 * A new site's file at `path`, filled as New Site asked, if it did. A site New Site fills is
 * built and filled under a temporary name beside `path`, then moved over it (#1870): a file there
 * is replaced only by a whole new site, so a fill that fails (a damaged template image, a full
 * disk) or a crash leaves it as it was, and the temporary file goes. Its images go through
 * `writer`.
 */
export async function newSiteStore(
  stores: Pick<SessionStores, "createStore" | "stageStore">,
  writer: StorageWriter,
  path: string,
  name: string,
  newSite?: NewSiteFill,
): Promise<ProjectStore> {
  if (newSite === undefined) return stores.createStore(path, name);
  const staged = stores.stageStore(path, name);
  try {
    await newSite.fill({
      store: staged.store,
      ...newSiteImporter(writer, staged.tempPath),
    });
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
 * Writes the site New Site asked for into a new site's file (2.14a, F-SITE-1): the template's
 * pages, Header and Footer, menu and settings, with its images as Media assets, or the Blank
 * template's without one (2.15c). Named as typed, in the chosen theme preset (the default theme
 * for a preset this build doesn't have). Main does it, since the images go into the site file.
 *
 * The images go through the storage writer, off the main thread as imports do (R13b), all in one
 * transaction ({@link storeImages}).
 */
export async function fillNewSite(
  target: NewSiteTarget,
  request: NewSiteRequest,
  template: TemplateReader,
): Promise<void> {
  // The quick start's own colours on the preset (3.11b), or the preset as it is.
  const theme = request.themeTokens ?? themePreset(request.theme) ?? DEFAULT_THEME;
  const folder = template(request.template ?? BLANK_TEMPLATE_ID);
  await storeImages(target, folder);
  const site = siteFromTemplate(folder.template, folder.images, {
    name: request.name,
    theme,
    ...(request.business === undefined ? {} : { business: request.business }),
    ...(request.pages === undefined ? {} : { pages: request.pages }),
  });
  timeStep("save the site", () => target.store.saveSite(site));
}

/**
 * Puts the template's images into the new site's file (#1852): each read, checked and hashed off
 * the main thread, then all of them stored in one transaction. Every image must hash as its
 * manifest says, which the site's Media items name, before anything is written: a shipped file
 * that differs (re-encoded, or a stale copy) fails the site clearly instead of making one whose
 * photos are missing. One commit, not one an image: on Windows, a commit's flush now and then waits
 * a second or more (#1625).
 */
async function storeImages(target: NewSiteImports, folder: TemplateFolder): Promise<void> {
  const { images } = folder;
  const items: ImportItem[] = [];
  let handedOver = false;
  try {
    for (const [index, image] of images.entries()) {
      // Numbered, never named, in the E2E tests' step times (#1560).
      const outcome = await timeStepLater(`prepare image ${index + 1} of ${images.length}`, () =>
        target.prepare(image.file, join(folder.imagesDir, image.file)),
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
    if (items.length === 0) return;
    handedOver = true;
    const stored = await timeStepLater("store the images", () => target.storeAll(items));
    if (stored.status !== "stored") {
      throw new Error(`Template ${folder.template.id}'s images couldn't be stored`);
    }
  } finally {
    // Once handed to the writer, each is used up, stored or not.
    if (!handedOver) for (const item of items) target.discard(item.prepared);
  }
}
