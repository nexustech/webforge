import { describe, expect, it } from "vitest";
import { formatFacts, formatList, formatNames, listParts } from "./list.js";

describe("lists as the catalogue's language joins them (#1754)", () => {
  it("joins two or more with no comma before the last, as British English does", () => {
    expect(formatList([])).toBe("");
    expect(formatList(["Claude"])).toBe("Claude");
    expect(formatList(["Claude", "Cursor"])).toBe("Claude and Cursor");
    expect(formatList(["“Home”", "“About”", "“Contact”"])).toBe("“Home”, “About” and “Contact”");
    expect(formatList(["Mon", "Tue"], { type: "or" })).toBe("Mon or Tue");
  });

  it("ends a list cut short with the count left out, as a plural", () => {
    expect(formatList(["“Home”", "“About”"], { more: 3 })).toBe("“Home”, “About” and 3 more");
    expect(formatList(["“Home”"], { more: 1 })).toBe("“Home” and 1 more");
    expect(formatList(["“Home”"], { more: 0 })).toBe("“Home”");
  });

  it("puts each name in quotation marks, and counts those past the most it says", () => {
    const names = ["Home", "About", "Contact"];
    expect(formatNames(names)).toBe("“Home”, “About” and “Contact”");
    expect(formatNames(names, { max: 3 })).toBe("“Home”, “About” and “Contact”");
    expect(formatNames(names, { max: 1 })).toBe("“Home” and 2 more");
    expect(formatNames([], { max: 1 })).toBe("");
  });

  it("gives the items of a list that isn't text in order, with the words between them", () => {
    expect(listParts(0, "or")).toEqual([]);
    expect(listParts(1, "or")).toEqual([{ item: 0 }]);
    expect(listParts(2, "or")).toEqual([{ item: 0 }, { words: " or " }, { item: 1 }]);
    expect(listParts(3)).toEqual([
      { item: 0 },
      { words: ", " },
      { item: 1 },
      { words: " and " },
      { item: 2 },
    ]);
  });

  it("puts one mark between separate facts", () => {
    expect(formatFacts(["Restaurant", "5 pages", "Warm"])).toBe("Restaurant · 5 pages · Warm");
    expect(formatFacts(["Restaurant"])).toBe("Restaurant");
  });
});
