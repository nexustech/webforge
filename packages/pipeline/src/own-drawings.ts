// What the site's own components drew, checked before a build uses it (#2163, ADR 0028 point 7).
import {
  OWN_DRAWING_CLASS,
  type OwnDrawing,
  type OwnDrawingsByKey,
  type ThemeTokens,
} from "@webforge/model";
import { cleanedDrawing, withoutClasses, withoutDeadButtons } from "@webforge/site-components";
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
 * shown, as for any other fault of the component's code: it's read as a website has it, without the
 * buttons that go nowhere. A drawing with neither is the same object, and a site without any loads
 * nothing.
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
      const isRefused = (name: string) => refused.has(name);
      const plain = names.some(isRefused) ? withoutClasses(html, isRefused) : html;
      if (parse !== undefined && !staysInPlace(withoutDeadButtons(plain), parse))
        changed[key] = { problem: faultIn(plain) };
      else if (plain !== html) changed[key] = { html: plain };
    }
    return Object.keys(changed).length === 0 ? drawings : { ...drawings, ...changed };
  };
}

/** The tags what a component drew is in, or has in it: see `ownDrawingElement`. */
const DRAWN_ROOTS = /<(\/?)(section|div)\b((?:[^"<>]|"[^"]*")*)>/gi;

/** Whether a tag with the attributes `text` is what a component's drawing is in. */
const isDrawnRoot = (text: string): boolean =>
  new RegExp(`\\sclass="${OWN_DRAWING_CLASS}[\\s"]`).test(text);

/**
 * `html`, pages as they're built, in two: what the site's own components drew, and the rest with
 * the element each is in. Someone else's code wrote the first, so its classes are taken apart from
 * the page's (`SiteCssOptions.ownCandidates`). Undefined where there is none. What one drew closes
 * every tag it opens, so its element ends where its own tag's count comes to nothing.
 */
export function drawnApart(html: string): {
  readonly page: string;
  readonly drawn: string | undefined;
} {
  if (!html.includes(OWN_DRAWING_CLASS)) return { page: html, drawn: undefined };
  const page: string[] = [];
  const drawn: string[] = [];
  let from = 0;
  let root: { readonly tag: string; open: number } | undefined;
  for (const { 0: whole, 1: closing, 2: tag = "", 3: text = "", index } of html.matchAll(
    DRAWN_ROOTS,
  )) {
    if (root === undefined) {
      if (closing !== "" || !isDrawnRoot(text)) continue;
      root = { tag, open: 1 };
      page.push(html.slice(from, index + whole.length));
      from = index + whole.length;
    } else if (tag === root.tag) {
      root.open += closing === "" ? 1 : -1;
      if (root.open > 0) continue;
      drawn.push(html.slice(from, index));
      from = index;
      root = undefined;
    }
  }
  (root === undefined ? page : drawn).push(html.slice(from));
  return { page: page.join(""), drawn: drawn.length === 0 ? undefined : drawn.join("\n") };
}
