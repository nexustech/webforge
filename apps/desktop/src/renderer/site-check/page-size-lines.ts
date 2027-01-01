import { formatFileSize, t } from "@webforge/i18n";
import { codeKindOf, type SiteCodePiece, type SiteWeights } from "@webforge/model";

/** What a phone downloads for each page, as the export's report lists it (#2286). */
export type PageSizeLines = {
  /** Each page by its title, heaviest first: "“Menu”: 470 KB". */
  readonly pages: readonly string[];
  /** What wasn't measured, and why: a line for each reason. */
  readonly notMeasured: readonly string[];
};

/** Whether a build that leaves `piece` out says nothing of it, as it does of a component. */
const isUnsaid = (piece: SiteCodePiece) => codeKindOf(piece) === "site";

/**
 * What wasn't measured and why, with `code` left out too. It gives no number: a build says once a
 * page that it left a kind of item out, however many there were.
 */
export function notMeasuredLines(
  { leftOut }: SiteWeights,
  code: readonly SiteCodePiece[],
): readonly string[] {
  return [
    ...(leftOut.untrusted || code.some(isUnsaid) ? [t("siteCheck.pageSize.untrusted")] : []),
    ...(leftOut.other ? [t("siteCheck.pageSize.leftOut")] : []),
  ];
}

/** {@link PageSizeLines} of `sizes`, a build that left `code` out. */
export const pageSizeLines = (
  sizes: SiteWeights,
  code: readonly SiteCodePiece[],
): PageSizeLines => ({
  pages: [...sizes.pages]
    .sort((a, b) => b.total - a.total)
    .map(({ path, title, total }) =>
      t("export.report.pageSize", {
        // As `quotablePageName` names one with no title, from the build, which has pages of its own.
        page: title.trim() === "" ? `${path}.html` : title,
        size: formatFileSize(total),
      }),
    ),
  notMeasured: notMeasuredLines(sizes, code),
});
