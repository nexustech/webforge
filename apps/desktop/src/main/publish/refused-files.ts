import { setImmediate } from "node:timers/promises";
import type { PageName } from "@webforge/model";
import type { ProjectStore } from "@webforge/storage";
import type { RefusedFiles, RefusedPaths } from "../../shared/refused-files.js";
import { logFailure } from "../log.js";
import type { SiteStore } from "../site/site-store.js";

/** How long the versions are searched for titles, looked at between two: main answers nothing in one. */
const SEARCH_MS = 200;
/** The most versions searched. */
const SEARCH_VERSIONS = 30;

const logLookUp = (error: unknown) =>
  logFailure("Webforge could not look up the pages a host kept", error);

/**
 * The titles of the pages that were at `files`, as far as they're found. A page the host refused to
 * remove is often gone from the open site, so its versions are searched, newest first: those
 * published to `destinationId`, by when they last were, then the others, then the open site. The first
 * page found at an address gives its name, which is the last one visitors knew it by. A version that
 * can't be read is passed over.
 */
async function titlesAt(
  site: Pick<SiteStore, "withStore">,
  destinationId: string,
  files: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const titles = new Map<string, string>();
  const read = <T>(work: (store: ProjectStore) => T) =>
    site.withStore<T | undefined>("shared", work, () => undefined);
  const versions = (await read((store) => store.listVersions())) ?? [];
  /** When a version was last published here, which a republish moves on; 0 for never. */
  const hereAt = ({ publishedTo }: (typeof versions)[number]) =>
    publishedTo?.destinationId === destinationId ? Date.parse(publishedTo.publishedAt) : 0;
  const inOrder = versions.toSorted((a, b) => hereAt(b) - hereAt(a));
  const searched = [...inOrder.slice(0, SEARCH_VERSIONS).map(({ id }) => id), undefined];
  const pagesRead = new Map<string, PageName | undefined>();
  const started = performance.now();
  let failed = false;
  for (const id of searched) {
    if (files.every((file) => titles.has(file)) || performance.now() - started > SEARCH_MS) break;
    const found = await read((store) => store.readPageTitles(id, pagesRead)).catch(
      (error: unknown) => {
        if (!failed) logLookUp(error);
        failed = true;
        return undefined;
      },
    );
    for (const file of files) {
      const title = found?.get(file);
      if (title !== undefined && title.trim() !== "" && !titles.has(file)) titles.set(file, title);
    }
    await setImmediate();
  }
  return titles;
}

/**
 * The files a host refused to remove (#3197), for *Your site is live*: each under `url`, the
 * destination's web address, or by its file alone without one, and each page with its title when a
 * version has it. The publish is live whatever becomes of this, so a failure is logged, never
 * reported as the publish's.
 */
export async function namedRefused(
  site: Pick<SiteStore, "withStore">,
  { destinationId, url }: { readonly destinationId: string; readonly url: string },
  { paths, ...counts }: RefusedPaths,
): Promise<RefusedFiles> {
  // The pages come first, and every one listed: documents are known by their file's name.
  const pages = paths.slice(0, counts.pages);
  const titles =
    pages.length === 0
      ? new Map<string, string>()
      : await titlesAt(site, destinationId, pages).catch((error: unknown) => {
          logLookUp(error);
          return new Map<string, string>();
        });
  const base = url === "" || url.endsWith("/") ? url : `${url}/`;
  return {
    ...counts,
    listed: paths.map((path) => {
      const title = titles.get(path);
      return { address: `${base}${path}`, ...(title === undefined ? {} : { title }) };
    }),
  };
}
