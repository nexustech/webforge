import type { PipelineResources, StoredMedia } from "@webforge/pipeline";
import { type CatalogueFont, FONT_CATALOGUE } from "@webforge/themes";
import type { ExportJob } from "../shared/export-worker-protocol.js";

/**
 * The font families there are files for in a job's build: the catalogue's, and the downloaded ones
 * the job's site uses (2.2), which the main process names, as the worker knows only the catalogue.
 */
export function fontsOf(job: Pick<ExportJob, "families">): CatalogueFont[] {
  return [...FONT_CATALOGUE, ...job.families];
}

/**
 * The pipeline's resources for a build of `job` (an export, a publish or a preview): the worker's
 * own, from `loadResources`, with the site's font files and the downloaded families it uses, which
 * come with the job (the main process read and checked them, 2.2), and the site's stored bytes
 * from `readMedia`, asked of the main process one at a time (R15).
 */
export async function resourcesFor(
  job: Pick<ExportJob, "fonts" | "families">,
  loadResources: () => Promise<PipelineResources>,
  readMedia: (hash: string) => Promise<StoredMedia | undefined>,
): Promise<PipelineResources> {
  const fonts = new Map(job.fonts.map((font) => [font.file, font.data]));
  return {
    ...(await loadResources()),
    readFont: async (face) => fonts.get(face.file),
    fonts: fontsOf(job),
    readMedia,
  };
}
