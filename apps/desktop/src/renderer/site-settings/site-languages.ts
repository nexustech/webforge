import { languageName } from "@webforge/i18n";
import { SITE_LANGUAGES } from "../../shared/site-languages.js";

/**
 * The languages to choose from, by name in alphabetical order, each storing its code. A site's
 * `current` language not on the list is offered too, shown as its code, so opening Site Settings
 * never changes it.
 */
export function languageOptions(
  current: string,
): readonly { readonly label: string; readonly value: string }[] {
  // Named and sorted once: the dialog asks again on every change to its values.
  listedOptions ??= SITE_LANGUAGES.map((code) => ({ label: languageName(code), value: code })).sort(
    (a, b) => a.label.localeCompare(b.label, "en"),
  );
  const listed: readonly string[] = SITE_LANGUAGES;
  return current === "" || listed.includes(current)
    ? listedOptions
    : [{ label: current, value: current }, ...listedOptions];
}

/** {@link SITE_LANGUAGES} by name, alphabetically, once first asked for. */
let listedOptions: readonly { readonly label: string; readonly value: string }[] | undefined;
