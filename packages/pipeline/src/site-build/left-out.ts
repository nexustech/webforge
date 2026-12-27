// What a build leaves out of a site before anything reads it (#2791), and what its report says.
import { type NodeDoc, type SitePage, type SiteSnapshot, snapshotWithout } from "@webforge/model";
import { type ComponentLibrary, type LeftOutReason, leftOutBy } from "@webforge/site-components";
import { kindIn } from "@webforge/site-components/catalogue-data";
import type { BuildWarning } from "../export-context.js";

/**
 * What the report calls each reason one of the site's own components was left out for (C5): what the
 * person can do about it differs. A drawing with nothing to see is the values' doing too.
 */
const CODES = {
  untrusted: "item-untrusted",
  values: "item-nothing-shown",
  empty: "item-nothing-shown",
  code: "item-faulty",
  "loose-list-item": "item-loose-list-item",
  "loose-table-part": "item-loose-table-part",
  "loose-in-table": "item-loose-in-table",
  "too-many-classes": "item-too-many-classes",
  newer: "item-newer",
} as const satisfies Record<Exclude<LeftOutReason, "unknown">, BuildWarning["code"]>;

/** A site without what the build leaves out, and what the report says of it on each page. */
type WithoutLeftOut = {
  readonly site: SiteSnapshot;
  readonly warningsOf: (page: SitePage) => readonly BuildWarning[];
};

/**
 * `site` without the elements a build can't draw with `library` ({@link leftOutBy}), so everything
 * after it, a page's first section and the thank-you page included, reads the site visitors get. A
 * page's report says once that it had an item this version can't show (#2158), and names each of
 * the site's own components it had once, with why (C1, C5). Those of the Header and Footer are theirs, given for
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
    let isUnknown = false;
    /** The names left out for each code, each once. */
    const named = new Map<BuildWarning["code"], Set<string>>();
    for (const node of nodes) {
      const reason = leftOutBy(kinds, node);
      if (reason === undefined) continue;
      if (reason === "unknown") {
        isUnknown = true;
        continue;
      }
      const names = named.get(CODES[reason]) ?? new Set();
      named.set(CODES[reason], names.add(kindIn(kinds, node.type)?.label ?? ""));
    }
    return [
      ...(isUnknown ? [{ code: "item-left-out" as const, ...where, detail: "" }] : []),
      ...[...named].flatMap(([code, names]) =>
        [...names].map((detail) => ({ code, ...where, detail })),
      ),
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
