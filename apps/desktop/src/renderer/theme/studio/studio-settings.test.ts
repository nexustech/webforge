import { TEXT_STYLES } from "@webforge/model";
import { TEXT_PARTS } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { STUDIO_SETTINGS } from "./studio-settings.js";

describe("what Theme Studio's Styles and Text tabs offer (5.57)", () => {
  it("offers the tokens by group in Styles, but those shown with the text or a kind's look", () => {
    expect(STUDIO_SETTINGS.styles.map((setting) => setting.id)).toEqual([
      "animations",
      "headings.case",
      "headings.tracking",
      "radius.box",
      "radius.field",
      "radius.selector",
      "images.corners",
      "sections.rhythm",
      "spacing",
      "shadow",
      "border",
      "effects.depth",
      "effects.noise",
    ]);
  });

  it("offers each text style's size, weight and line height in Text, then links", () => {
    expect(STUDIO_SETTINGS.text.map((setting) => setting.id)).toEqual([
      ...TEXT_STYLES.flatMap((style) => TEXT_PARTS.map((part) => `typeScale.${style}.${part}`)),
      "links.underline",
    ]);
  });
});
