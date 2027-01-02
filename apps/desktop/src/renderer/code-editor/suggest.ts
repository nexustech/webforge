import type { Completion, CompletionResult } from "@codemirror/autocomplete";
import { t } from "@webforge/i18n";
import type { SiteNames } from "./site-names.js";

/** What of the site a name is, where it's being typed: a class (`.hero`) or an anchor (`#hours`). */
export type NameKind = "class" | "anchor";

/** The site's names of `kind`, suggested for the name being typed from `from`. */
export function suggestNames(names: SiteNames, kind: NameKind, from: number): CompletionResult {
  const isClass = kind === "class";
  return {
    from,
    options: (isClass ? names.classes : names.ids).map(
      (name): Completion => ({
        label: name,
        type: isClass ? "class" : "constant",
        ...(isClass ? {} : { detail: t("codeEditor.complete.anchor") }),
      }),
    ),
    validFor: /^[\w-]*$/,
  };
}
