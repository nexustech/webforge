import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type SiteSnapshot, type SiteWeights, siteToSnapshot } from "@webforge/model";
import { type BuiltSite, buildSite, createDrawingsCheck, siteWeights } from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import {
  drawnForBuild,
  isEvenSection,
  siteLibrary,
  textDownTo,
  withStoredComponents,
} from "@webforge/site-components";
import { siteFromTemplate } from "@webforge/templates";
import type { TemplateFolder } from "@webforge/templates/node";
import { themePreset } from "@webforge/themes";

/**
 * Exports `folder`'s template into `dir`, as a site made from it starts: in the template's own
 * theme, through the export pipeline, its photos from the template's folder. Returns the pages'
 * paths in the export (`index.html`, `about.html`, …).
 */
export async function exportTemplate(
  { template, images, imagesDir }: TemplateFolder,
  dir: string,
): Promise<string[]> {
  const theme = themePreset(template.site.theme.preset) ?? template.site.theme;
  const site = siteFromTemplate(template, images, {
    name: template.site.settings.general.name,
    theme,
  });
  const blobs = new Map(
    images.map((image) => [image.hash, new Uint8Array(readFileSync(join(imagesDir, image.file)))]),
  );
  return exportSnapshot(siteToSnapshot(site, blobs), dir);
}

/** The components a site is made of, for a fixture site made from all of them. */
export const { components } = siteLibrary;

/** What the Edit panel and Site Check measure a text by, for a fixture site that checks it (#3026). */
export { isEvenSection, textDownTo };

/**
 * Exports `snapshot` into `dir` through the export pipeline, without the app, with what its own
 * components drew checked as the app's worker does. Returns the pages' paths in the export.
 */
export async function exportSnapshot(snapshot: SiteSnapshot, dir: string): Promise<string[]> {
  return pagesOf(await buildInto(snapshot, dir));
}

/** {@link exportSnapshot}, and what Site Check would say a phone downloads for each page (#2286). */
export async function exportWeighed(snapshot: SiteSnapshot, dir: string): Promise<SiteWeights> {
  return siteWeights(await buildInto(snapshot, dir), snapshot);
}

/** The paths of `built`'s pages. */
const pagesOf = (built: BuiltSite) =>
  [...built.files.keys()].filter((path) => path.endsWith(".html"));

/** Builds `snapshot` and writes it into `dir`. */
async function buildInto(snapshot: SiteSnapshot, dir: string): Promise<BuiltSite> {
  const resources = await loadNodeResources();
  const own = Object.values(snapshot.components ?? {});
  const drawings = await createDrawingsCheck()(snapshot.drawings ?? {}, snapshot.theme, resources);
  const library =
    own.length === 0
      ? siteLibrary
      : withStoredComponents(siteLibrary, own, drawnForBuild(drawings));
  const built = await buildSite(snapshot, library, resources);
  for (const [path, bytes] of built.files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  return built;
}
