// Helpers more than one stage of the site build uses (#2637), written once.
import type { NodeDoc, SitePage, SiteSnapshot } from "@webforge/model";
import { sha256 } from "../hash.js";
import type { PipelineResources } from "../resources.js";
import { BuildError } from "./types.js";

export function contentHash(data: string | Uint8Array): string {
  return sha256(data).slice(0, 10);
}

/** Whether `page` has the back-to-top button: Site Settings ask for it, and it doesn't hide it. */
export function showsBackToTop(site: SiteSnapshot, page: SitePage): boolean {
  return site.backToTop === true && page.hideBackToTop !== true;
}

/** Throws a `cancelled` {@link BuildError} once `signal` is aborted. */
export function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new BuildError("cancelled", "The build was cancelled");
}

/**
 * The original bytes of an image or document: the snapshot's own, or those the site stores under
 * its hash (R15). `mime`, when given, must be the stored type: a document is exported under its
 * type's extension. `undefined` when there are none.
 */
export async function bytesOf(
  item: { readonly data?: Uint8Array | undefined; readonly hash?: string | undefined },
  resources: PipelineResources,
  mime?: string,
): Promise<Uint8Array | undefined> {
  if (item.data !== undefined) return item.data;
  if (item.hash === undefined || resources.readMedia === undefined) return undefined;
  const stored = await resources.readMedia(item.hash);
  if (stored === undefined || (mime !== undefined && stored.mime !== mime)) return undefined;
  return stored.data;
}

export function allNodes(site: SiteSnapshot): NodeDoc[] {
  return [
    ...site.layout.header,
    ...site.layout.footer,
    ...site.pages.flatMap((page) => page.doc.content),
  ];
}

/** Encodes the text files a build writes. */
export const text = new TextEncoder();
