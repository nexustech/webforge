import type { StorageWriter } from "../storage-writer.js";
import { inlineStorageWriter } from "../storage-writer.test-helper.js";
import { createSiteReaders, type SiteReaders } from "./site-readers.js";

/**
 * What reads a site's ZIP or a version to open as a new site, on the calling thread, for tests
 * (#2751): each opening's thread is an inline storage writer, or what `start` gives.
 */
export function inlineSiteReaders(
  start: () => Pick<StorageWriter, "ask" | "stop"> = () => inlineStorageWriter(),
): SiteReaders {
  return createSiteReaders(start);
}
