// The site build's documents stage (#2637).
import { DOCUMENT_EXTENSIONS, type SiteSnapshot } from "@webforge/model";
import type { PipelineResources } from "../resources.js";
import { bytesOf, stopIfCancelled } from "./shared.js";
import type { BuildState } from "./types.js";

/**
 * The documents pages link to, copied unchanged under their Media name (1.28), with their paths by
 * id. Documents nothing links to aren't exported; a link to one deleted from Media goes nowhere.
 */
export async function documentStage(
  state: BuildState,
  site: SiteSnapshot,
  documentIds: ReadonlySet<string>,
  resources: PipelineResources,
): Promise<Map<string, string>> {
  const { files, signal } = state;
  const documentPaths = new Map<string, string>();
  for (const id of [...documentIds].sort()) {
    stopIfCancelled(signal);
    const item = site.documents?.find((document) => document.id === id);
    if (item === undefined) continue;
    const data = await bytesOf(item, resources, item.mimeType);
    if (data === undefined) continue;
    const path = `files/${item.name}.${DOCUMENT_EXTENSIONS[item.mimeType]}`;
    files.set(path, data);
    documentPaths.set(id, path);
  }
  return documentPaths;
}
