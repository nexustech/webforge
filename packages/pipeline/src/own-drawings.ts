// What the site's own components drew, checked before a build uses it (#2163, ADR 0028 point 7).
import type { OwnDrawing, OwnDrawingsByKey, ThemeTokens } from "@webforge/model";
import { cleanedDrawing, withoutClasses } from "@webforge/site-components";
import {
  classCandidates,
  type StyleResources,
  siteStylesheetSource,
  tailwindLoaders,
} from "./css.js";
import { staysInPlace } from "./drawing-parse.js";
import { createOwnClassGate, type OwnClassGate } from "./own-class-gate.js";

/** `drawings` as a build of a site with `theme` may use them; see {@link createDrawingsCheck}. */
export type DrawingsCheck = (
  drawings: OwnDrawingsByKey,
  theme: ThemeTokens,
  resources: StyleResources,
) => Promise<OwnDrawingsByKey>;

/**
 * What's wrong with the code that drew `html`, which doesn't stay in its place. With each list's item
 * in a list and each table's part in a table (`cleanedDrawing`), it's what is in a table and in no
 * cell of it; anything else has no name.
 */
const faultIn = (html: string) => (/<table\b/i.test(html) ? "loose-in-table" : "code");

/**
 * Checks what a site's own components drew before a build uses it: a class the canvas's stylesheet
 * would refuse, by what it compiles to ({@link createOwnClassGate}), is taken out of the HTML. So
 * it's in no page, and neither the site's stylesheet nor the one a developer makes again from its
 * pages has it. One a browser would read as more than its own element ({@link staysInPlace}) can't be
 * shown, as for any other fault of the component's code. A drawing with neither is the same object,
 * and a site without any loads nothing.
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
    // Loaded here, as only a build of a site with a component of its own reads HTML as a browser.
    const parse = classesOf.size === 0 ? undefined : (await import("parse5")).parse;
    const changed: Record<string, OwnDrawing> = {};
    for (const [key, { html, names }] of classesOf) {
      const plain = names.some((name) => refused.has(name)) ? withoutClasses(html, refused) : html;
      if (parse !== undefined && !staysInPlace(plain, parse))
        changed[key] = { problem: faultIn(plain) };
      else if (plain !== html) changed[key] = { html: plain };
    }
    return Object.keys(changed).length === 0 ? drawings : { ...drawings, ...changed };
  };
}
