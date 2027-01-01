import { MAX_REFUSED_LISTED, type RefusedPaths } from "../shared/refused-files.js";

/** Whether `path` is a page's file: a page's copy for AI (`about.md`) isn't one. */
const isPage = (path: string) => path.endsWith(".html");
/** Whether `path` is a document the person added to the site, which the build puts in `files/`. */
const isDocument = (path: string) => path.startsWith("files/");

/** The files a host refused to remove (#3197), as main is told of them: what a person knows by name. */
export function refusedPaths(refused: readonly string[]): RefusedPaths {
  const documents = refused.filter(isDocument);
  const pages = refused.filter((path) => isPage(path) && !isDocument(path));
  return {
    pages: pages.length,
    documents: documents.length,
    others: refused.length - pages.length - documents.length,
    paths: [...pages.sort(), ...documents.sort()].slice(0, MAX_REFUSED_LISTED),
  };
}
