import { t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import {
  allowedFilesOf,
  type CodeLanguage,
  refusedFiles,
  type UsedSelectors,
} from "@webforge/site-check";
import type { Catalogue } from "@webforge/site-components/catalogue-data";

/** Something the editor marks in the code: where it is (`to` exclusive), how serious, and why. */
export type CodeMark = {
  readonly from: number;
  readonly to: number;
  /** An error is red, a warning amber and the rest faint. */
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
};

/** What the editor's checks read besides the code: the site, and what its pages have. */
export type CodeChecks = {
  readonly site: SiteDoc;
  /** The variables the site's styles define: the theme's, then Tailwind's (`--text-xl`). */
  readonly variables: readonly string[];
  /** The classes and ids the pages have; left out, rules aren't checked for matching nothing. */
  readonly used?: UsedSelectors | undefined;
  /** Whether the owner has confirmed the addresses Settings allow (#649). */
  readonly allowListConfirmed: boolean;
  /** The site's components as data, its own included (#2158): what writes the code they hold. */
  readonly components: Catalogue;
};

/**
 * The files from other websites in `code` that would stop the export (Site Check's *Must fix*, C8),
 * found by the function its rule goes by, so the two agree.
 */
export function refusedMarks(
  code: string,
  language: CodeLanguage,
  { site, allowListConfirmed }: Pick<CodeChecks, "site" | "allowListConfirmed">,
): CodeMark[] {
  // A copy of it can be kept with the site, but not for a script, whose addresses stay as they are.
  const message = t(
    language === "javascript" ? "codeEditor.lint.externalScript" : "codeEditor.lint.external",
  );
  return refusedFiles(code, language, allowedFilesOf(site, allowListConfirmed)).map(
    ({ from, to }) => ({ from, to, severity: "error", message }),
  );
}
