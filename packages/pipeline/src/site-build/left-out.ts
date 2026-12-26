// What a build leaves out of a site before anything reads it (#2791), and what its report says.
import { type NodeDoc, type SitePage, type SiteSnapshot, snapshotWithout } from "@webforge/model";
import { type ComponentLibrary, leftOutBy } from "@webforge/site-components";
import { kindIn } from "@webforge/site-components/catalogue-data";
import type { BuildWarning } from "../export-context.js";

/** A site without what the build leaves out, and what the report says of it on each page. */
type WithoutLeftOut = {
  readonly site: SiteSnapshot;
  readonly warningsOf: (page: SitePage) => readonly BuildWarning[];
};

/**
 * `site` without the elements a build can't draw with `library` ({@link leftOutBy}), so everything
 * after it, a page's first section and the thank-you page included, reads the site visitors get. A
 * page's report says once that it had an item this version can't show (#2158), and names each of
 * the site's own components it had once (C1). Those of the Header and Footer are theirs, given for
 * each page that shows them: the report lists each once.
 */
export function withoutLeftOut(site: SiteSnapshot, library: ComponentLibrary): WithoutLeftOut {
  const kinds = library.components;
  const { site: kept, leftOut } = snapshotWithout(
    site,
    (node) => leftOutBy(kinds, node) !== undefined,
  );
  /** What the report says of `nodes`, left out of `where`. */
  const linesOf = (
    nodes: readonly NodeDoc[],
    where: Pick<BuildWarning, "page" | "place">,
  ): BuildWarning[] => {
    const unknown = nodes.some((node) => leftOutBy(kinds, node) === "unknown");
    const names = nodes.flatMap((node) =>
      leftOutBy(kinds, node) === "not-ready" ? [kindIn(kinds, node.type)?.label ?? ""] : [],
    );
    return [
      ...(unknown ? [{ code: "item-left-out" as const, ...where, detail: "" }] : []),
      ...[...new Set(names)].map((detail) => ({
        code: "item-not-ready" as const,
        ...where,
        detail,
      })),
    ];
  };
  const header = linesOf(leftOut.header, { page: "", place: "header" });
  const footer = linesOf(leftOut.footer, { page: "", place: "footer" });
  const warningsOf = ({ path, hideHeader, hideFooter }: SitePage) => [
    ...(hideHeader === true ? [] : header),
    ...linesOf(leftOut.pages.get(path) ?? [], { page: path }),
    ...(hideFooter === true ? [] : footer),
  ];
  return { site: kept, warningsOf };
}
