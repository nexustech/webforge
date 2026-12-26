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
 * the site's own components it had once (C1).
 */
export function withoutLeftOut(site: SiteSnapshot, library: ComponentLibrary): WithoutLeftOut {
  const kinds = library.components;
  const { site: kept, leftOut } = snapshotWithout(
    site,
    (node) => leftOutBy(kinds, node) !== undefined,
  );
  if (leftOut.length === 0) return { site: kept, warningsOf: () => [] };
  const nodesOn = (on: string) =>
    leftOut.flatMap((each) =>
      (typeof each.on === "string" ? each.on : `page:${each.on.page}`) === on ? [each.node] : [],
    );
  const header = nodesOn("header");
  const footer = nodesOn("footer");
  const warningsFor = (nodes: readonly NodeDoc[], page: string): BuildWarning[] => {
    const unknown = nodes.some((node) => leftOutBy(kinds, node) === "unknown");
    const names = nodes.flatMap((node) =>
      leftOutBy(kinds, node) === "not-ready" ? [kindIn(kinds, node.type)?.label ?? ""] : [],
    );
    return [
      ...(unknown ? [{ code: "item-left-out" as const, page, detail: "" }] : []),
      ...[...new Set(names)].map((name) => ({
        code: "item-not-ready" as const,
        page,
        detail: name,
      })),
    ];
  };
  return {
    site: kept,
    warningsOf: (page) =>
      warningsFor(
        [
          ...(page.hideHeader === true ? [] : header),
          ...nodesOn(`page:${page.path}`),
          ...(page.hideFooter === true ? [] : footer),
        ],
        page.path,
      ),
  };
}
