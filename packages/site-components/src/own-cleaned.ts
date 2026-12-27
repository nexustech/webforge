// A drawing cleaned, and whether it shows anything (C4, C5): no React, so main reads it too.
import { type OwnDrawing, type OwnDrawingProblem, plainText } from "@webforge/model";
import { kindIn } from "./component-facts.js";
import { placedValue } from "./drawn-values.js";
import { cleanOwnHtml, HOLE_ATTRIBUTE, HOLE_TAGS } from "./own-html.js";
import type { StoredData } from "./stored-data.js";

/**
 * The longest HTML shown of one element, in characters, before it's cleaned: cleaning runs where
 * the page is drawn, on the editor's own thread, and the worst this long takes a second or two.
 * `contract.d.ts` in packages/component tells whoever writes a component.
 */
export const OWN_DRAWING_MAX = 100_000;

/** What each drawing was cleaned to. */
const cleaned = new WeakMap<OwnDrawing, OwnDrawing>();

/** The tags that hold text: with none in it, a class or a style on one is no more to see. */
const TEXT_TAG =
  "h[1-6]|p|span|a|li|strong|b|em|i|u|s|small|mark|sub|sup|blockquote|q|cite|code|pre|kbd|abbr|" +
  "time|address|summary|dt|dd|caption|figcaption|br";

/**
 * Something that shows without any text, in cleaned HTML: a picture that kept its address (one on
 * the web loses it), a line, or an element with a look of its own that isn't there for its text.
 * Only ever for cleaned HTML, where a `<` starts a tag: thousands of bare ones take it seconds.
 */
const SHOWS_WITHOUT_TEXT = new RegExp(
  `<(?:(?:svg|hr)\\b|img\\s[^>]*?\\bsrc="[^"]|(?!(?:img|${TEXT_TAG})\\b)[^>]*\\s(?:class|style)="[^"])`,
  "i",
);

/** Whether `html`, cleaned, would leave nothing on the page to see or click. */
export const isEmpty = (html: string): boolean =>
  !SHOWS_WITHOUT_TEXT.test(html) && plainText(html) === "";

function clean(drawing: OwnDrawing): OwnDrawing {
  if ("problem" in drawing) return drawing;
  // Before it's cleaned, or cleaning it would be what takes too long.
  if (drawing.html.length > OWN_DRAWING_MAX) return { problem: "values" };
  return { html: cleanOwnHtml(drawing.html) };
}

/**
 * `drawing` cleaned, for the canvas and an exported page alike (ADR 0028 point 7, `cleanOwnHtml`):
 * nothing in it runs, posts or loads. Its pictures, links and rich text are still places for them
 * (`filledDrawing`). Cleaned once, however often it's drawn.
 */
export function cleanedDrawing(drawing: OwnDrawing): OwnDrawing {
  const known = cleaned.get(drawing);
  if (known !== undefined) return known;
  const made = clean(drawing);
  cleaned.set(drawing, made);
  return made;
}

/** A picture's or a rich text's place in cleaned HTML, where a value is always in double quotes. */
const PLACE = new RegExp(`<(img|div)\\s[^>]*?\\b${HOLE_ATTRIBUTE}="([^"]*)"`, "g");

/**
 * Why `drawing`, of an element of the site's own component `def` with `props`, shows nothing, or
 * undefined for one that shows: what a build leaves the element out for (`leftOutBy`). As
 * `filledDrawing` decides it, but before a page is drawn: a picture that's chosen shows here, even
 * one since deleted from Media, which the build's report names itself.
 */
export function nothingShownBy(
  def: Pick<StoredData, "fields" | "defaults">,
  drawing: OwnDrawing,
  props: Readonly<Record<string, unknown>>,
): OwnDrawingProblem | "empty" | undefined {
  const shown = cleanedDrawing(drawing);
  if ("problem" in shown) return shown.problem;
  if (!isEmpty(shown.html)) return undefined;
  const isFilled = [...shown.html.matchAll(PLACE)].some(([, tag, name = ""]) => {
    const field = kindIn(def.fields, name);
    return (
      field !== undefined &&
      field.kind === HOLE_TAGS[tag as "img" | "div"] &&
      placedValue(
        field,
        Object.hasOwn(props, name) ? props[name] : undefined,
        def.defaults[name],
      ) !== undefined
    );
  });
  return isFilled ? undefined : "empty";
}
