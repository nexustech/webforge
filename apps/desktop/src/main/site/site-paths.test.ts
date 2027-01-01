import { describe, expect, it } from "vitest";
import {
  findProjectArgument,
  normalisedPath,
  samePath,
  siteFileId,
  withExtension,
} from "./site-paths.js";

// One rule for whether two paths name one site file, and one id for it (#1969). "Café" is written
// composed (NFC, as typed) and decomposed (NFD, as Finder and APFS give it).
const CAFE_TYPED = "/Users/ann/Sites/Caf\u00e9.wforge";
const CAFE_FROM_FINDER = "/Users/ann/Sites/Cafe\u0301.wforge";
const WINDOWS_BAKERY = String.raw`C:\Users\Ann\Sites\Bakery.wforge`;

describe("normalisedPath (#1969)", () => {
  it("lower-cases on Windows and macOS, whose volumes ignore case, and not on Linux", () => {
    expect(normalisedPath(WINDOWS_BAKERY, "win32")).toBe(
      String.raw`c:\users\ann\sites\bakery.wforge`,
    );
    expect(normalisedPath("/Users/Ann/Sites/Bakery.wforge", "darwin")).toBe(
      "/users/ann/sites/bakery.wforge",
    );
    expect(normalisedPath("/home/ann/Sites/Bakery.wforge", "linux")).toBe(
      "/home/ann/Sites/Bakery.wforge",
    );
  });

  it("resolves the path in full, as its system writes it", () => {
    expect(normalisedPath(String.raw`C:\Sites\..\Sites\.\Bakery.wforge`, "win32")).toBe(
      String.raw`c:\sites\bakery.wforge`,
    );
    expect(normalisedPath("/home/ann/x/../Bakery.wforge", "linux")).toBe("/home/ann/Bakery.wforge");
  });
});

describe("samePath (#1969)", () => {
  it("finds one file in two capitalisations on Windows and macOS, and two on Linux", () => {
    expect(samePath(WINDOWS_BAKERY, String.raw`c:\users\ann\sites\BAKERY.wforge`, "win32")).toBe(
      true,
    );
    expect(
      samePath("/Users/ann/Sites/Bakery.wforge", "/users/ann/sites/bakery.wforge", "darwin"),
    ).toBe(true);
    expect(samePath("/home/ann/Bakery.wforge", "/home/ann/bakery.wforge", "linux")).toBe(false);
  });

  it("finds one file in an accent typed and an accent from Finder", () => {
    expect(CAFE_TYPED).not.toBe(CAFE_FROM_FINDER);

    expect(samePath(CAFE_TYPED, CAFE_FROM_FINDER, "darwin")).toBe(true);
  });

  it("keeps the two accents apart on Windows and Linux, whose file systems keep two files", () => {
    expect(samePath(CAFE_TYPED, CAFE_FROM_FINDER, "linux")).toBe(false);
    expect(samePath(`C:${CAFE_TYPED}`, `C:${CAFE_FROM_FINDER}`, "win32")).toBe(false);
  });

  it("tells two files apart", () => {
    expect(
      samePath("/Users/ann/Sites/Bakery.wforge", "/Users/ann/Sites/Cafe.wforge", "darwin"),
    ).toBe(false);
  });
});

describe("siteFileId (#1969)", () => {
  // Each from the code before #1969 (backups' pathKey, recent-sites' recentSiteId), on its system:
  // a change would move every backup folder and Recent entry already made.
  it.each([
    ["/home/ann/sites/bakery.wforge", "linux", "a550e44c6f0a62e35793983f6f042142"],
    [WINDOWS_BAKERY, "win32", "6aa652979991492795d8a5bf69a6c158"],
    [CAFE_TYPED, "darwin", "928871bfc2b1c81548c89bef5c2ef3ae"],
  ] as const)("keeps %s's id on %s", (path, platform, id) => {
    expect(siteFileId(path, platform)).toBe(id);
  });

  it("is one id for one file in two capitalisations", () => {
    expect(siteFileId(WINDOWS_BAKERY, "win32")).toBe(
      siteFileId(String.raw`c:\users\ann\sites\BAKERY.wforge`, "win32"),
    );
  });
});

describe("withExtension", () => {
  it("adds the ending only when it is missing, in any letter case", () => {
    expect(withExtension("site", ".wforge")).toBe("site.wforge");
    expect(withExtension("bakery.com", ".wforge")).toBe("bakery.com.wforge");
    expect(withExtension("home.jpg", ".png")).toBe("home.jpg.png");
    expect(withExtension("site.wforge", ".wforge")).toBe("site.wforge");
    expect(withExtension("SITE.WFORGE", ".wforge")).toBe("SITE.WFORGE");
  });
});

describe("findProjectArgument", () => {
  it("finds a .wforge path among the command-line arguments", () => {
    expect(findProjectArgument(["Webforge.exe", "C:\\Sites\\Bakery.wforge"])).toBe(
      "C:\\Sites\\Bakery.wforge",
    );
    expect(
      findProjectArgument(["electron", "apps/desktop", "--flag=x.wforge", "/sites/A.WFORGE"]),
    ).toBe("/sites/A.WFORGE");
  });

  it("ignores the executable and other arguments", () => {
    expect(findProjectArgument(["/Applications/x.wforge"])).toBeUndefined();
    expect(findProjectArgument(["Webforge.exe", "--remote-debugging-port=0"])).toBeUndefined();
  });
});
