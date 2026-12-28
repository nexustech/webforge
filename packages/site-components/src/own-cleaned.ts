// A drawing cleaned, and whether it shows anything (C4, C5): no React, so main reads it too.
import {
  type FieldData,
  type OwnDrawing,
  type OwnDrawingProblem,
  plainText,
} from "@webforge/model";
import { kindIn } from "./component-facts.js";
import { placedValue } from "./drawn-values.js";
import {
  classesIn,
  cleanOwnHtml,
  HOLE_ATTRIBUTE,
  HOLE_TAGS,
  looseTagIn,
  NO_FIELD,
} from "./own-html.js";

/**
 * The longest HTML shown of one element, in characters, before it's cleaned and after: cleaning runs
 * where the page is drawn, on the editor's own thread, and the worst this long takes a second or two.
 * `contract.d.ts` in packages/component tells whoever writes a component.
 */
export const OWN_DRAWING_MAX = 100_000;

/**
 * The most different classes one element's drawing has: the canvas's stylesheet is compiled again
 * as it's edited, and each class is checked alone first, which takes milliseconds for a heavy one
 * (`max-[1px]:select`). A whole section seldom has a hundred. One with more is shown nowhere, so the
 * canvas never styles less of it than the website. `contract.d.ts` tells whoever writes a component.
 */
export const OWN_CLASSES_MAX = 400;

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

/** A link's tag in cleaned HTML, opening or closing, and its attributes. */
const LINK_TAG = /<(\/?)a(\s[^>]*)?>/gi;

/** The place of a link with nothing chosen, which a component's own `<a>` hasn't. */
const NOT_CHOSEN = ` ${HOLE_ATTRIBUTE}="${NO_FIELD}"`;

/** Whether `classes` make a button of a link: daisyUI's `btn`. */
export const isButton = (classes: string): boolean => /(?:^|\s)btn(?:\s|$)/.test(classes);

/** Whether a link with `attributes` is a button that goes nowhere: no address, nor a place for one. */
const isDeadButton = (attributes: string): boolean =>
  isButton(/\sclass="([^"]*)"/i.exec(attributes)?.[1] ?? "") &&
  !/\shref="/i.test(attributes) &&
  (attributes.includes(NOT_CHOSEN) || !attributes.includes(` ${HOLE_ATTRIBUTE}="`));

/**
 * `html`, cleaned, with `write` in place of each button that goes nowhere (#2163): a website has
 * none, as it has no Button without its link (#1256). `isField` is whether its link is one of the
 * component's fields, so there to choose. The cleaning can leave a link deep in another, so a
 * button ends at its own closing tag, not the first: what's left has every tag closed too.
 */
export function replaceDeadButtons(
  html: string,
  write: (button: string, isField: boolean) => string,
): string {
  let written = "";
  let from = 0;
  let button: { readonly start: number; readonly isField: boolean; open: number } | undefined;
  for (const { 0: tag, 1: closing, 2: attributes = "", index } of html.matchAll(LINK_TAG)) {
    if (button === undefined) {
      if (closing !== "" || !isDeadButton(attributes)) continue;
      button = { start: index, isField: attributes.includes(NOT_CHOSEN), open: 1 };
      continue;
    }
    button.open += closing === "" ? 1 : -1;
    if (button.open > 0) continue;
    const end = index + tag.length;
    written += html.slice(from, button.start);
    written += write(html.slice(button.start, end), button.isField);
    from = end;
    button = undefined;
  }
  return written + html.slice(from);
}

/** `html`, cleaned, as a website has it: without its buttons that go nowhere. */
export const withoutDeadButtons = (html: string): string => replaceDeadButtons(html, () => "");

/** Whether `html`, cleaned, would leave nothing on the page to see or click. */
export const isEmpty = (html: string): boolean =>
  !SHOWS_WITHOUT_TEXT.test(html) && plainText(html) === "";

function clean(drawing: OwnDrawing): OwnDrawing {
  if ("problem" in drawing) return drawing;
  // Before it's cleaned, or cleaning it would be what takes too long.
  if (drawing.html.length > OWN_DRAWING_MAX) return { problem: "values" };
  const html = cleanOwnHtml(drawing.html);
  // A bare `&` is written `&amp;`. Said here too, as what's cleaned once is cleaned again by the
  // build: the canvas would show one that the website leaves out.
  if (html.length > OWN_DRAWING_MAX) return { problem: "values" };
  const problem =
    looseTagIn(html) ?? (classesIn(html).size > OWN_CLASSES_MAX ? "too-many-classes" : undefined);
  return problem === undefined ? { html } : { problem };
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

/**
 * The longest HTML shown of one element with its pictures, links and rich text in it, in
 * characters, as {@link nothingIn} counts them. A component can put one text in many places, so what
 * it wrote says little of it. `contract.d.ts` in packages/component tells whoever writes one.
 */
export const OWN_FILLED_MAX = 500_000;

/** About what a chosen picture is written with besides its alt text: a `<picture>` and its sizes. */
const PICTURE_LENGTH = 1_000;

/** A place in cleaned HTML, where a value is always in double quotes. */
const PLACE = new RegExp(
  `<(${Object.keys(HOLE_TAGS).join("|")})\\s[^>]*?\\b${HOLE_ATTRIBUTE}="([^"]*)"`,
  "g",
);

/** The fields of one of the site's own components, and their defaults (`StoredData`). */
type OwnFields = {
  readonly fields: Readonly<Record<string, FieldData>>;
  readonly defaults: Readonly<Record<string, unknown>>;
};

/**
 * What gives the value each place in an element's HTML gets, by `placedValue`: undefined for one
 * that's empty. Made once for an element: each field's is worked out once, however many places it
 * has and parts of the HTML are asked about, as a rich text is cleaned for it.
 */
function placesOf(def: OwnFields, props: Readonly<Record<string, unknown>>) {
  const values = new Map<string, unknown>();
  return (html: string) =>
    [...html.matchAll(PLACE)].map(([, tag, name = ""]) => {
      const field = kindIn(def.fields, name);
      if (field === undefined || field.kind !== HOLE_TAGS[tag as keyof typeof HOLE_TAGS]) {
        return { kind: undefined, value: undefined };
      }
      if (!values.has(name)) {
        const given = Object.hasOwn(props, name) ? props[name] : undefined;
        values.set(name, placedValue(field, given, def.defaults[name]));
      }
      return { kind: field.kind, value: values.get(name) };
    });
}

/**
 * Why `html`, what an element of the site's own component `def` with `props` drew, cleaned, shows
 * nothing once its pictures, links and rich text are in it, or undefined for one that shows. The
 * one rule, asked before any is put in: the canvas goes by it (`filledDrawing`), and so do a build
 * and Site Check, which say what's left out (`leftOutBy`). One deleted from Media has no place here:
 * the component was drawn as if none were chosen (`withoutGonePictures`).
 */
export function nothingIn(
  html: string,
  def: OwnFields,
  props: Readonly<Record<string, unknown>>,
): "values" | "empty" | undefined {
  const placedIn = placesOf(def, props);
  const placed = placedIn(html);
  // What a website has of it: neither what's in a button that goes nowhere, nor a place in one.
  const shown = withoutDeadButtons(html);
  let length = html.length;
  for (const { kind, value } of placed) {
    if (value === undefined) continue;
    length += typeof value === "string" ? value.length : JSON.stringify(value).length;
    if (kind === "media") length += PICTURE_LENGTH;
  }
  if (length > OWN_FILLED_MAX) return "values";
  if (!isEmpty(shown)) return undefined;
  return isFilled(shown === html ? placed : placedIn(shown)) ? undefined : "empty";
}

/** Whether a picture or a text goes in one of `placed`: a link's words are the component's own. */
const isFilled = (placed: ReturnType<ReturnType<typeof placesOf>>): boolean =>
  placed.some(({ kind, value }) => kind !== "link" && value !== undefined);

/** A main heading in cleaned HTML, and what's in it. */
const MAIN_HEADING = /<h1(?:\s[^>]*)?>([\s\S]*?)<\/h1>/gi;

/**
 * How many main headings a website has of `html`, what an element of `def` with `props` drew,
 * cleaned: each `<h1>` with words or a picture in it, as an empty one is no heading of the page's.
 */
export function headingsShownIn(
  html: string,
  def: OwnFields,
  props: Readonly<Record<string, unknown>>,
): number {
  const placedIn = placesOf(def, props);
  return [...withoutDeadButtons(html).matchAll(MAIN_HEADING)].filter(([, inside = ""]) =>
    hasContent(inside, placedIn),
  ).length;
}

/** Whether `html`, cleaned, has words or a picture in it, those put in its places among them. */
const hasContent = (html: string, placedIn: ReturnType<typeof placesOf>): boolean =>
  plainText(html) !== "" || /<img\s[^>]*?\bsrc="[^"]/i.test(html) || isFilled(placedIn(html));

/**
 * Whether `html`, what an element of `def` with `props` drew, cleaned, has a button with something
 * to see in it, if only an icon, whose link, one of the component's fields, isn't chosen: one the
 * person can put right, unlike a button the component gave no link itself. A website has neither.
 */
export function hasUnlinkedButton(
  html: string,
  def: OwnFields,
  props: Readonly<Record<string, unknown>>,
): boolean {
  if (!html.includes(NOT_CHOSEN)) return false;
  const placedIn = placesOf(def, props);
  let found = false;
  replaceDeadButtons(html, (button, isField) => {
    found ||= isField && (!isEmpty(button) || isFilled(placedIn(button)));
    return "";
  });
  return found;
}

/** Why `drawing`, of an element of `def` with `props`, shows nothing: {@link nothingIn}, or its own problem. */
export function nothingShownBy(
  def: OwnFields,
  drawing: OwnDrawing,
  props: Readonly<Record<string, unknown>>,
): OwnDrawingProblem | "empty" | undefined {
  const shown = cleanedDrawing(drawing);
  return "problem" in shown ? shown.problem : nothingIn(shown.html, def, props);
}
