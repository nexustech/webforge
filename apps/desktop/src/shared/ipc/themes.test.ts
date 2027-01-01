import { DEFAULT_THEME, type ThemeId } from "@webforge/model";
import { describe, expectTypeOf, it } from "vitest";
import { describeChannels } from "./contract-kit.test-helper.js";
import {
  type KeepOutcome,
  type OwnTheme,
  type OwnThemesListed,
  type ThemesApi,
  themesChannels,
} from "./themes.js";

/** One of the person's own themes: a built-in one, kept under a name of theirs. */
const OWN: OwnTheme = {
  ...DEFAULT_THEME,
  own: { id: "bakery-colours" as ThemeId, name: "Bakery" },
};

describeChannels("themes", themesChannels, {
  list: { response: { themes: [OWN], damaged: false } },
  keep: { request: [OWN, false] },
});

describe("ThemesApi, from the themes calls (#1987)", () => {
  it("is what the hand-written interface said", () => {
    expectTypeOf<ThemesApi["list"]>().toEqualTypeOf<() => Promise<OwnThemesListed>>();
    expectTypeOf<ThemesApi["keep"]>().toEqualTypeOf<
      (theme: OwnTheme, closing: boolean) => Promise<KeepOutcome>
    >();
    expectTypeOf<ThemesApi["remove"]>().toEqualTypeOf<(id: ThemeId) => Promise<null>>();
  });
});
