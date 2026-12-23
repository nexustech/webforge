import { THEME_SETTINGS } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { themeFieldName, themeFieldOf } from "./theme-field-name.js";

describe("the Theme tab's field names (5.57, CT-3)", () => {
  it("names each setting's field as the Theme tab and the Edit panel's reveal have it", () => {
    expect(
      ["preset", "colors.primary", "fonts.pairing", "fonts.accent", "textScale"].map(themeFieldOf),
    ).toEqual(["preset", "color.primary", "fonts.pairing", "fonts.accent", "textScale"]);
    expect(themeFieldOf("typeScale.h2.size")).toBe("textSize.h2");
    expect(themeFieldOf("radius.field")).toBe("token.radius.field");
    expect(themeFieldOf("effects.noise")).toBe("token.effects.noise");
    // What the tab doesn't draw keeps its own id: no two settings share a name.
    expect(themeFieldOf("inverse.primary")).toBe("inverse.primary");
    expect(themeFieldOf("typeScale.h2.weight")).toBe("typeScale.h2.weight");
    expect(themeFieldOf("ownColors")).toBe("ownColors");
    const names = THEME_SETTINGS.map(themeFieldName);
    expect(new Set(names).size).toBe(names.length);
  });

  it("refuses a setting the theme doesn't have", () => {
    expect(() => themeFieldOf("radius.nowhere")).toThrow("No theme setting radius.nowhere");
  });
});
