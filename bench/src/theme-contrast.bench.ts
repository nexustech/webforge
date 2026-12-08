import { COLOR_ROLES, type ThemeTokens, themeTokensSchema } from "@webforge/model";
import { CURATED_THEMES, themeContrast } from "@webforge/themes";
import { describe, test } from "vitest";
import { measure } from "./measure.js";

// What a theme change tells an AI about contrast (AS-6, #2110) is worked out in the window, on the
// renderer's main thread, for every setThemeTokens and checkThemeTokens, each theme step of a
// plan, and each planning pass. §10 sets it no budget; it is checked against its baseline only.

const [curated] = CURATED_THEMES;
if (curated === undefined) throw new Error("no curated theme");
const { inverse: _own, ...rest } = curated;
/** A curated theme without reversed colours of its own: reversed sections copy the page's. */
const withoutOwn = themeTokensSchema.parse(rest);

const withColors = (theme: ThemeTokens, colors: Partial<ThemeTokens["colors"]>) =>
  themeTokensSchema.parse({ ...theme, colors: { ...theme.colors, ...colors } });

describe("a theme change's contrast for an AI", () => {
  test("one pale main colour", async ({ bench }) => {
    const after = withColors(curated, { primary: { l: 0.85, c: 0.12, h: 150 } });
    await measure(bench, "theme-contrast-one-colour", () => {
      themeContrast(curated, after);
    });
  });

  test("a whole palette of greys, on a theme without reversed colours of its own", async ({
    bench,
  }) => {
    const grey = Object.fromEntries(COLOR_ROLES.map((role) => [role, { l: 0.6, c: 0, h: 0 }]));
    const after = withColors(withoutOwn, grey);
    await measure(bench, "theme-contrast-whole-palette", () => {
      themeContrast(withoutOwn, after);
    });
  });
});
