import { describe, expect, it } from "vitest";
import { SIMPLE_MODE_CODES, simpleModeCodes } from "./simple-mode.js";

describe("SIMPLE_MODE_CODES", () => {
  it.each([
    "4.19:1, needs 4.5:1",
    "contrast 3:1",
    "#405f39",
    "Where #1A7F5A is used",
    "16 px",
    "16px",
    "In px, 0 to 400",
    "The Home page is always index.html.",
    "File name: about.html",
    "When you publish by FTP or SFTP",
  ])("finds a code in %j", (text) => {
    expect(SIMPLE_MODE_CODES.test(text)).toBe(true);
  });

  it.each([
    "Brand is hard to read on Third surface",
    "Hard to read on the page.",
    "Colour 2",
    "Used 3 times",
    "Larger",
    "Open the Home page at 10:15",
    "The same as “About us”",
  ])("finds none in %j", (text) => {
    expect(SIMPLE_MODE_CODES.test(text)).toBe(false);
  });

  it("lists the texts that hold one", () => {
    expect(simpleModeCodes(["Larger", "16 px", "Colour 1"])).toEqual(["16 px"]);
  });
});
