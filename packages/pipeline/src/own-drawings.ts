// What the site's own components drew, checked before a build uses it (#2163, ADR 0028 point 7).
import type { OwnDrawingsByKey, ThemeTokens } from "@webforge/model";
import { cleanedDrawing, withoutClasses } from "@webforge/site-components";
import {
  classCandidates,
  type StyleResources,
  siteStylesheetSource,
  tailwindLoaders,
} from "./css.js";
import { createOwnClassGate, type OwnClassGate } from "./own-class-gate.js";

/** `drawings` as a build of a site with `theme` may use them; see {@link createDrawingsCheck}. */
export type DrawingsCheck = (
  drawings: OwnDrawingsByKey,
  theme: ThemeTokens,
  resources: StyleResources,
) => Promise<OwnDrawingsByKey>;

/**
 * Checks what a site's own components drew before a build uses it: a class the canvas's stylesheet
 * would refuse, by what it compiles to ({@link createOwnClassGate}), is taken out of the HTML. So
 * it's in no page, and neither the site's stylesheet nor the one a developer makes again from its
 * pages has it. A drawing with none is the same object, and a site without any loads nothing.
 */
export function createDrawingsCheck(): DrawingsCheck {
  let gate: OwnClassGate | undefined;
  return async (drawings, theme, resources) => {
    const classesOf = new Map<string, { readonly html: string; readonly names: string[] }>();
    for (const [key, drawing] of Object.entries(drawings)) {
      const cleaned = cleanedDrawing(drawing);
      if ("problem" in cleaned) continue;
      classesOf.set(key, { html: cleaned.html, names: classCandidates(cleaned.html) });
    }
    gate ??= createOwnClassGate(tailwindLoaders(resources));
    const source = siteStylesheetSource({ theme, candidates: [], fontsUrl: "" });
    const names = [...classesOf.values()].flatMap((each) => each.names);
    const refused = new Set(await gate.refused(source, [...new Set(names)]));
    if (refused.size === 0) return drawings;
    return Object.fromEntries(
      Object.entries(drawings).map(([key, drawing]) => {
        const drawn = classesOf.get(key);
        return drawn?.names.some((name) => refused.has(name)) === true
          ? [key, { html: withoutClasses(drawn.html, refused) }]
          : [key, drawing];
      }),
    );
  };
}
