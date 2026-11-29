import { describe, expect, it } from "vitest";
import { languageName } from "./language-name.js";

describe("languageName (#1718)", () => {
  it("names a language, and one of a country, in the app's language", () => {
    expect(languageName("en")).toBe("English");
    expect(languageName("de-AT")).toBe("German (Austria)");
  });

  it("gives back what isn't a language code at all", () => {
    expect(languageName("not a code")).toBe("not a code");
  });
});
