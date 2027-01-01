import { formatFileSize, plural, t } from "@webforge/i18n";
import {
  codeKindOf,
  type KeepsCode,
  type SiteCodePiece,
  type SiteDoc,
  type SiteWeights,
  siteCodePieces,
  siteToSnapshot,
} from "@webforge/model";

/** What a phone downloads for each page, as the export's report lists it (#2286). */
export type PageSizeLines = {
  /** Each page by its title, heaviest first: "“Menu”: 470 KB". */
  readonly pages: readonly string[];
  /** What wasn't measured, and why: a line for each reason. */
  readonly notMeasured: readonly string[];
};

/**
 * How many of `pieces` of untrusted code a build leaves blank without a word: the site's own code,
 * but neither its components', which the build reports, nor the addresses it allows, which load
 * nothing.
 */
export const siteCodeIn = (pieces: readonly SiteCodePiece[]): number =>
  pieces.filter((piece) => codeKindOf(piece) === "site" && piece.kind !== "allowList").length;

/** How many pieces of `site`'s code an export that `keeps` only some of it left blank. */
export const codeLeftOut = (site: SiteDoc, keeps: KeepsCode): number =>
  siteCodeIn(siteCodePieces(site).filter((piece) => !keeps(piece.text, codeKindOf(piece))));

/** What wasn't measured and why, with `code` pieces of the site's own code left blank. */
export function notMeasuredLines({ leftOut }: SiteWeights, code: number): readonly string[] {
  const untrusted = leftOut.untrusted + code;
  return [
    ...(untrusted === 0 ? [] : [plural("siteCheck.pageSize.untrusted", untrusted)]),
    ...(leftOut.other === 0 ? [] : [plural("siteCheck.pageSize.leftOut", leftOut.other)]),
  ];
}

/** {@link PageSizeLines} of `sizes`, a build of `site`'s. */
export function pageSizeLines(sizes: SiteWeights, site: SiteDoc, code: number): PageSizeLines {
  const titles = new Map(
    siteToSnapshot(site, new Map()).pages.map((page) => [page.path, page.title]),
  );
  return {
    pages: [...sizes.pages]
      .sort((a, b) => b.total - a.total)
      .map(({ path, total }) =>
        t("export.report.pageSize", {
          page: titles.get(path) ?? path,
          size: formatFileSize(total),
        }),
      ),
    notMeasured: notMeasuredLines(sizes, code),
  };
}
