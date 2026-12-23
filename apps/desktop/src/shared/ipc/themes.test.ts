import { DEFAULT_THEME, type ThemeId } from "@webforge/model";
import { describe, expectTypeOf, it } from "vitest";
import { describeChannels } from "./contract-kit.test-helper.js";
import { type OwnTheme, type ThemesApi, themesChannels } from "./themes.js";

/** One of the person's own themes: a built-in one, kept under a name of theirs. */
const OWN: OwnTheme = {
  ...DEFAULT_THEME,
  own: { id: "bakery-colours" as ThemeId, name: "Bakery" },
};

describeChannels("themes", themesChannels, {
  list: { response: [OWN] },
  keep: { request: [OWN] },
});

describe("ThemesApi, from the themes calls (#1987)", () => {
  it("is what the hand-written interface said", () => {
    expectTypeOf<ThemesApi["list"]>().toEqualTypeOf<() => Promise<OwnTheme[]>>();
    expectTypeOf<ThemesApi["keep"]>().toEqualTypeOf<
      (theme: OwnTheme) => Promise<"kept" | "full">
    >();
    expectTypeOf<ThemesApi["remove"]>().toEqualTypeOf<(id: ThemeId) => Promise<null>>();
  });
});
