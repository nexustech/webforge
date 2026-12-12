import { graphemes } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { canvasPointerForTest, LONG_NAMES, siteWideForTest, styleAsksForTest } from "./fixtures.js";

describe("LONG_NAMES (#1767)", () => {
  it.each(Object.entries(LONG_NAMES))("has a %s 60 characters long", (_, name) => {
    expect(graphemes(name)).toHaveLength(60);
  });
});

describe("siteWideForTest (#2011)", () => {
  const question = {
    action: "Delete Page?",
    confirm: "Delete",
    destructive: true,
    affectedPages: 2,
  };

  it("answers with agree, which a test can change between questions, and keeps what it asked", async () => {
    const siteWide = siteWideForTest({ agree: false });
    expect(await siteWide.confirmSiteWide(question)).toBe(false);
    siteWide.agree = true;
    expect(await siteWide.confirmSiteWide(question)).toBe(true);
    expect(siteWide.asked).toEqual([question, question]);
  });

  it("agrees unless told otherwise", async () => {
    expect(await siteWideForTest().confirmSiteWide(question)).toBe(true);
  });
});

describe("styleAsksForTest (#2011)", () => {
  it("asks with one set of confirmations, beyond the page and for the theme's look alike", () => {
    const asks = styleAsksForTest();
    expect(asks.theme.siteWide).toBe(asks.siteWide);
  });
});

describe("canvasPointerForTest (#2011)", () => {
  it("records what it's told to show, in order", () => {
    const pointer = canvasPointerForTest();
    pointer.outline("a");
    pointer.markDrop(null);
    expect(pointer.calls).toEqual([
      ["outline", "a"],
      ["markDrop", null],
    ]);
  });
});
