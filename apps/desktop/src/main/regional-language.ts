import type { App } from "electron";
import { e2eValue } from "./e2e-hooks.js";

const lower = (language: string) => language.toLowerCase();

/** The language a tag names, without its region: `en` for `en-GB`. */
export const baseOf = (language: string) => lower(language).split("-")[0] ?? "";

/**
 * The regional kind of `language` to use, of those `available`: `language` itself when it has a
 * region, else the first of the computer's languages that is a kind of it (`en` on a computer in
 * `de-DE`, then `en-GB` → `en-GB`). None when neither is available. Matching ignores case.
 */
export function regionalLanguageFor(
  language: string,
  available: readonly string[],
  computerLanguages: readonly string[],
): string | undefined {
  const regional = available.filter((candidate) => candidate.includes("-"));
  const find = (wanted: string) => regional.find((candidate) => lower(candidate) === lower(wanted));
  return (
    find(language) ??
    computerLanguages
      .filter((candidate) => baseOf(candidate) === baseOf(language))
      .map(find)
      .find((found) => found !== undefined)
  );
}

/**
 * The computer's languages, as a new site's is chosen from them (#3092): first how it writes times
 * and dates (its regional format, `en-GB` for a computer in the UK whose menus are in American
 * English), then the languages the person reads, most preferred first. Asked once Electron is
 * ready, or `getSystemLocale` throws. The E2E tests give the whole list, or a site they make would
 * differ from one computer to the next.
 *
 * The format's country is asked for by itself: a Mac in American English with the UK as its region
 * can give its locale as `en-US@rg=gbzzzz`, and its country as `GB`. On Windows the country is the
 * regional format's too, not the country setting's.
 */
export function newSiteLanguages(
  app: Pick<App, "getSystemLocale" | "getLocaleCountryCode" | "getPreferredSystemLanguages">,
  given: string | undefined = e2eValue("newSiteLanguages"),
): readonly string[] {
  if (given !== undefined) return given.split(",");
  const format = `${baseOf(app.getSystemLocale())}-${app.getLocaleCountryCode()}`;
  return [format, ...app.getPreferredSystemLanguages()];
}
