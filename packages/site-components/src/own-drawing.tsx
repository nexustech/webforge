import { OWN_DRAWING_CLASS, plainText } from "@webforge/model";
import type { ReactNode } from "react";
import type { ComponentDef } from "./component-def.js";
import type { OwnDrawing, OwnDrawingProblem } from "./own-drawing-of.js";
import { fillHoles, type PlacedElement } from "./own-fill.js";
import { cleanOwnHtml } from "./own-html.js";

/**
 * The longest HTML shown of one element, in characters, before it's cleaned: cleaning runs where
 * the page is drawn, on the editor's own thread, and the worst this long takes a second or two.
 * `contract.d.ts` in packages/component tells whoever writes a component.
 */
export const OWN_DRAWING_MAX = 100_000;

/** What lays that element out, as every one has: compiled with the classes in the drawing. */
export const OWN_DRAWING_CLASSES = ["relative", "isolate", "flow-root"] as const;

/** A drawing with its pictures, links and rich text, or why there's none, `empty` with nothing to show. */
export type FilledDrawing =
  | { readonly html: string }
  | { readonly problem: OwnDrawingProblem | "empty" };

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
const isEmpty = (html: string): boolean => !SHOWS_WITHOUT_TEXT.test(html) && plainText(html) === "";

function clean(drawing: OwnDrawing): OwnDrawing {
  if ("problem" in drawing) return drawing;
  // Before it's cleaned, or cleaning it would be what takes too long.
  if (drawing.html.length > OWN_DRAWING_MAX) return { problem: "values" };
  return { html: cleanOwnHtml(drawing.html) };
}

/**
 * `drawing` cleaned, for the canvas and an exported page alike (ADR 0028 point 7, `cleanOwnHtml`):
 * nothing in it runs, posts or loads. Its pictures, links and rich text are still places for them
 * ({@link filledDrawing}). Cleaned once, however often it's drawn.
 */
export function cleanedDrawing(drawing: OwnDrawing): OwnDrawing {
  const known = cleaned.get(drawing);
  if (known !== undefined) return known;
  const made = clean(drawing);
  cleaned.set(drawing, made);
  return made;
}

/**
 * What `element`, one of the site's own component `def`, shows: its drawing cleaned, with the
 * pictures, links and rich text it holds now put in their places for the page it's on. Undefined
 * while it has no drawing. The canvas and a build both show this, so the two can't differ.
 */
export function filledDrawing(
  def: Pick<ComponentDef, "fields" | "defaults" | "place">,
  element: PlacedElement,
): FilledDrawing | undefined {
  const drawing = element.context.drawing?.(element.id);
  const shown = drawing === undefined ? undefined : cleanedDrawing(drawing);
  if (shown === undefined || "problem" in shown) return shown;
  const html = fillHoles(shown.html, def, element);
  if (html === undefined) return { problem: "values" };
  return isEmpty(html) ? { problem: "empty" } : { html };
}

/**
 * `shown` as an element of the page: a `<section>` for a section, as Webforge's own are, or a
 * `<div>`. It keeps what's in it to itself: its margins (`flow-root`), what it places
 * (`relative`) and what it stacks (`isolate`). Nothing where there is nothing to show.
 */
export function ownDrawingElement(shown: FilledDrawing | undefined, isSection: boolean): ReactNode {
  if (shown === undefined || "problem" in shown) return null;
  const Root = isSection ? "section" : "div";
  return (
    <Root
      className={[OWN_DRAWING_CLASS, ...OWN_DRAWING_CLASSES].join(" ")}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: cleaned, and filled by Webforge, in filledDrawing.
      dangerouslySetInnerHTML={{ __html: shown.html }}
    />
  );
}
