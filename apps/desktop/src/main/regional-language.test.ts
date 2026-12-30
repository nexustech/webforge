import { describe, expect, it } from "vitest";
import { newSiteLanguages, regionalLanguageFor } from "./regional-language.js";

const OFFERED = ["de", "de-AT", "en", "en-GB", "en-US", "fr"];

describe("regionalLanguageFor (#3092)", () => {
  it("takes the first of the computer's languages that is a kind of the one asked for", () => {
    expect(regionalLanguageFor("en", OFFERED, ["en-GB", "en-US"])).toBe("en-GB");
    expect(regionalLanguageFor("en", OFFERED, ["de-AT", "en-US", "en-GB"])).toBe("en-US");
    expect(regionalLanguageFor("de", OFFERED, ["en-GB", "de-AT"])).toBe("de-AT");
  });

  it("passes over a language that isn't offered, for the next", () => {
    expect(regionalLanguageFor("en", OFFERED, ["en-IN", "en-GB"])).toBe("en-GB");
    expect(regionalLanguageFor("en", OFFERED, ["en-IN"])).toBeUndefined();
    // Never a bare one: it says no region.
    expect(regionalLanguageFor("fr", OFFERED, ["fr"])).toBeUndefined();
  });

  it("finds none when the computer speaks another language, rather than any region", () => {
    expect(regionalLanguageFor("en", OFFERED, ["de-DE"])).toBeUndefined();
    expect(regionalLanguageFor("en", OFFERED, [])).toBeUndefined();
  });

  it("keeps a language that has its region, whatever the computer's", () => {
    expect(regionalLanguageFor("en-US", OFFERED, ["en-GB"])).toBe("en-US");
  });

  it("ignores case, and gives the language as it's offered", () => {
    expect(regionalLanguageFor("EN", OFFERED, ["en-gb"])).toBe("en-GB");
    expect(regionalLanguageFor("en-gb", OFFERED, [])).toBe("en-GB");
  });
});

describe("newSiteLanguages (#3092)", () => {
  const app = {
    getSystemLocale: () => "en-GB",
    getLocaleCountryCode: () => "GB",
    getPreferredSystemLanguages: () => ["en-US", "de-DE"],
  };

  it("puts how the computer writes dates before the languages its person reads", () => {
    expect(newSiteLanguages(app)).toEqual(["en-GB", "en-US", "de-DE"]);
  });

  it("takes the region a Mac keeps beside its language", () => {
    // As GitHub's macOS runner answered, set to American English with the UK as its region.
    const mac = {
      getSystemLocale: () => "en-US@rg=gbzzzz",
      getLocaleCountryCode: () => "GB",
      getPreferredSystemLanguages: () => ["en-US"],
    };
    expect(newSiteLanguages(mac)).toEqual(["en-GB", "en-US"]);
  });

  it("is the E2E tests' whole list when they give one", () => {
    expect(newSiteLanguages(app, "en-IE,fr-FR")).toEqual(["en-IE", "fr-FR"]);
  });
});
