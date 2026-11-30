/** Names of languages in the app's language, English: "German (Austria)". */
const NAMES = new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "standard" });

/**
 * `code`'s name in the app's language ("en-GB" gives "English (United Kingdom)"), or the code
 * itself for one without a name: a site's language in Site Settings, the computer's in Diagnostics
 * (#1718).
 */
export function languageName(code: string): string {
  try {
    return NAMES.of(code) ?? code;
  } catch {
    // Not a language code at all.
    return code;
  }
}
