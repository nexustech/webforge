import { SITE_NAME_MAX } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { shownSiteName } from "./site-name.js";

describe("shownSiteName (#3147)", () => {
  it("shows a name somebody typed as it is", () => {
    expect(shownSiteName("Rosa's Café & Bar", "My site")).toBe("Rosa's Café & Bar");
  });

  it("puts a name from somebody else's file on one line, without what nobody can see", () => {
    expect(shownSiteName("Rosa's\r\nBakery\u2028\tand Café", "My site")).toBe(
      "Rosa's Bakery and Café",
    );
    // A change of direction, which would turn round the words after it.
    expect(shownSiteName("\u202EyrekaB\u202C\u0007", "My site")).toBe("yrekaB");
  });

  it("cuts a name to as long as a site's may be", () => {
    expect(shownSiteName("A".repeat(5_000), "My site")).toBe("A".repeat(SITE_NAME_MAX));
  });

  it("gives the fallback for a name with nothing to show", () => {
    for (const name of ["", "   ", "\u202E\u200B\n"]) {
      expect(shownSiteName(name, "My site"), JSON.stringify(name)).toBe("My site");
    }
  });
});
