import { OWN_DRAWING_CLASS, plainText } from "@webforge/model";
import type { ReactNode } from "react";
import { sanitizeCustomCode } from "./custom-code.js";

/**
 * Why an element of one of the site's own components has nothing to show: its code isn't
 * confirmed on this computer, it can't be drawn with the values it has now, its code is at fault,
 * or it was written for a newer Webforge.
 */
type OwnDrawingProblem = "untrusted" | "values" | "code" | "newer";

/**
 * What came of drawing one element of a site's own components (C4, ADR 0028): its HTML as its code
 * wrote it, not cleaned yet, or why there's none. One object for each answer: what it's cleaned to
 * is kept by it.
 */
export type OwnDrawing = { readonly html: string } | { readonly problem: OwnDrawingProblem };

/**
 * The longest HTML shown of one element, in characters, before it's cleaned: cleaning runs where
 * the page is drawn, on the editor's own thread, and the worst this long takes a second or two.
 * `contract.d.ts` in packages/component tells whoever writes a component.
 */
export const OWN_DRAWING_MAX = 100_000;

/** What lays that element out, as every one has: compiled with the classes in the drawing. */
export const OWN_DRAWING_CLASSES = ["relative", "isolate", "flow-root"] as const;

/** A drawing as it may be shown: its cleaned HTML, or why it can't be, `empty` with nothing left. */
type CleanedDrawing = { readonly html: string } | { readonly problem: OwnDrawingProblem | "empty" };

/** What each drawing was cleaned to. */
const cleaned = new WeakMap<OwnDrawing, CleanedDrawing>();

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

function clean(drawing: OwnDrawing): CleanedDrawing {
  if ("problem" in drawing) return drawing;
  // Before it's cleaned, or cleaning it would be what takes too long.
  if (drawing.html.length > OWN_DRAWING_MAX) return { problem: "values" };
  const html = sanitizeCustomCode(drawing.html);
  return isEmpty(html) ? { problem: "empty" } : { html };
}

/**
 * `drawing` as it may be shown, on the canvas and in an exported page alike (ADR 0028 point 7):
 * nothing in it runs or posts, and no web address in its attributes or styles loads. A class can
 * still name one (`bg-[url(https://…)]`): the canvas's content security policy blocks that request, and
 * an exported page has no such policy (#2163). Cleaned once, however often it's drawn.
 */
export function cleanedDrawing(drawing: OwnDrawing): CleanedDrawing {
  const known = cleaned.get(drawing);
  if (known !== undefined) return known;
  const made = clean(drawing);
  cleaned.set(drawing, made);
  return made;
}

/**
 * `drawing` as an element of the page: a `<section>` for a section, as Webforge's own are, or a
 * `<div>`. It keeps what's in it to itself: its margins (`flow-root`), what it places
 * (`relative`) and what it stacks (`isolate`). Nothing where there is nothing to show.
 */
export function ownDrawingElement(drawing: OwnDrawing | undefined, isSection: boolean): ReactNode {
  const shown = drawing === undefined ? undefined : cleanedDrawing(drawing);
  if (shown === undefined || "problem" in shown) return null;
  const Root = isSection ? "section" : "div";
  return (
    <Root
      className={[OWN_DRAWING_CLASS, ...OWN_DRAWING_CLASSES].join(" ")}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: cleaned by cleanedDrawing, just above.
      dangerouslySetInnerHTML={{ __html: shown.html }}
    />
  );
}
