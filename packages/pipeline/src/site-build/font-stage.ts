// The site build's fonts stage (#2637).
import type { SiteSnapshot } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import { fontFacesFor, usesAccentFont } from "@webforge/themes";
import type { PipelineResources } from "../resources.js";
import { stopIfCancelled } from "./shared.js";
import { BuildError, type BuildEvent, type BuildRun, type BuildState } from "./types.js";

/** The fonts stage: only the fonts the theme uses, each checked against the catalogue. */
export async function* fontStage(
  state: BuildState,
  site: SiteSnapshot,
  resources: PipelineResources,
  caches: BuildRun["caches"],
  candidates: readonly string[],
): AsyncGenerator<BuildEvent, void> {
  const { files, signal } = state;
  // Only the fonts the theme uses (2.2), each exactly the file the catalogue (or the download) lists.
  stopIfCancelled(signal);
  yield { stage: "fonts" };
  const accent = usesAccentFont(candidates);
  for (const face of fontFacesFor(site.theme, resources.fonts, { accent })) {
    const data = await resources.readFont(face);
    const checked = caches?.fonts.get(face.file);
    const known =
      checked !== undefined &&
      data !== undefined &&
      Buffer.from(checked.buffer, checked.byteOffset, checked.byteLength).equals(data);
    if (
      !known &&
      (data === undefined || data.byteLength !== face.bytes || sha256(data) !== face.sha256)
    ) {
      throw new BuildError("missing-font", `The font file ${face.file} is missing or damaged`);
    }
    if (data !== undefined) caches?.fonts.set(face.file, data);
    files.set(`assets/fonts/${face.file}`, data);
  }
}
