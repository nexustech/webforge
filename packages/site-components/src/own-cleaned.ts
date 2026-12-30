// A drawing cleaned, and whether it shows anything (C4, C5): no React, so main reads it too.
import { type OwnDrawing, type OwnDrawingProblem, plainText } from "@webforge/model";
import { type DrawnFields, valueByPlace } from "./drawn-values.js";
import {
  attributeOf,
  attributesIn,
  BEHAVIOUR_ATTRIBUTE,
  classesIn,
  cleanOwnHtml,
  HOLE_ATTRIBUTE,
  HOLE_TAGS,
  looseTagIn,
  NO_FIELD,
  OPENING_TAG,
  pressedAsOne,
} from "./own-html.js";
import {
  type OwnBehaviour,
  type OwnPart,
  ownPartsIn,
  withoutControls,
  withPartsReady,
} from "./own-parts.js";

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

/** A link's or a button's tag in cleaned HTML, opening or closing, and its attributes. */
const PRESSED_TAG = /<(\/?)(a|button)(\s[^>]*)?>/gi;

/** The place of a link with nothing chosen, which a component's own `<a>` hasn't. */
const NOT_CHOSEN = ` ${HOLE_ATTRIBUTE}="${NO_FIELD}"`;

/** Whether `classes` make a button of a link: daisyUI's `btn`. */
export const isButton = (classes: string): boolean => /(?:^|\s)btn(?:\s|$)/.test(classes);

const classesOf = (attributes: string): string =>
  attributeOf(attributesIn(attributes), "class") ?? "";

const SPAN_TAG = /<(\/?)span(\s[^"<>]*(?:"[^"]*"[^"<>]*)*)?>/gi;

/**
 * Whether all that's in a link, whose inside is the start of `rest`, is one button, as a `<button>`
 * in a link is written (`pressedAsOne`): the link is then that button, though it has no `btn` itself.
 * It's read only as far as the next link's tag, or links deep in links would each read all the rest.
 */
function holdsOneButton(rest: string): boolean {
  if (!/^\s*<span\s/i.test(rest)) return false;
  const end = rest.search(/<\/?a[\s>]/i);
  // One in it, after the button: the cleaning leaves it there when it was in a tag that's gone.
  if (!rest.startsWith("</", end)) return false;
  const inside = rest.slice(0, end);
  let open = 0;
  for (const { 0: whole, 1: closing, 2: attributes = "", index } of inside.matchAll(SPAN_TAG)) {
    if (open === 0 && !isButton(classesOf(attributes))) return false;
    open += closing === "" ? 1 : -1;
    if (open === 0) return inside.slice(index + whole.length).trim() === "";
  }
  return false;
}

/**
 * Whether a tag with `attributes`, and `rest` after it, is a button that goes nowhere: a link that
 * looks like one, with no address nor a place for one, or any `<button>` but a carousel's arrow, as
 * it has nothing to do (#2164).
 */
function isDeadButton(tag: string, attributes: string, rest: string): boolean {
  // Read one after another: what's typed into one's value can look like another.
  const all = attributesIn(attributes);
  if (tag === "button") return attributeOf(all, BEHAVIOUR_ATTRIBUTE) === undefined;
  return (
    attributeOf(all, "href") === undefined &&
    (attributeOf(all, HOLE_ATTRIBUTE) ?? NO_FIELD) === NO_FIELD &&
    (isButton(attributeOf(all, "class") ?? "") || holdsOneButton(rest))
  );
}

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
  for (const match of html.matchAll(PRESSED_TAG)) {
    const { 0: whole, 1: closing, 2: tag = "", 3: attributes = "", index } = match;
    if (button === undefined) {
      if (closing !== "") continue;
      if (!isDeadButton(tag, attributes, html.slice(index + whole.length))) continue;
      const isField = tag === "a" && attributes.includes(NOT_CHOSEN);
      button = { start: index, isField, open: 1 };
      continue;
    }
    button.open += closing === "" ? 1 : -1;
    if (button.open > 0) continue;
    const end = index + whole.length;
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

/** `html`, a drawing as it was written, cleaned, and as it's shown; undefined for one that's too long. */
export function keptOf(
  html: string,
): { readonly kept: string; readonly pressed: string } | undefined {
  // Before it's cleaned, or cleaning it would be what takes too long.
  if (html.length > OWN_DRAWING_MAX) return undefined;
  const kept = cleanOwnHtml(html);
  // As it's shown: a list's item in a button can be in no place of its own once the button is a word
  // of the link round it.
  const pressed = pressedAsOne(kept);
  // A bare `&` is written `&amp;`. Said here too, as what's cleaned once is cleaned again by the
  // build: the canvas would show one that the website leaves out.
  return pressed.length > OWN_DRAWING_MAX ? undefined : { kept, pressed };
}

function clean(drawing: OwnDrawing): OwnDrawing {
  if ("problem" in drawing) return drawing;
  const its = keptOf(drawing.html);
  if (its === undefined) return { problem: "values" };
  const { kept, pressed } = its;
  const loose = looseTagIn(pressed);
  if (loose !== undefined) return { problem: loose };
  const ready = withPartsReady(kept);
  if ("problem" in ready) return ready;
  return classesIn(ready.html).size > OWN_CLASSES_MAX ? { problem: "too-many-classes" } : ready;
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

/** And one that opens larger, besides its alt text again: the link round it. */
const ENLARGE_LENGTH = 300;

/** About what Webforge writes for a carousel, with its buttons and dots, or for tabs, and for each in one. */
const FRAME_LENGTHS: Readonly<Partial<Record<OwnPart["name"], number>>> = {
  carousel: 4_000,
  slide: 60,
  tabs: 1_000,
  tab: 250,
  next: 300,
  previous: 300,
};

/**
 * What gives the value each place in an element's HTML gets, by {@link valueByPlace}: undefined for
 * one that's empty; and whether it's a picture that opens larger. Made once for an element, whatever
 * parts of the HTML are asked about.
 */
function placesOf(def: DrawnFields, props: Readonly<Record<string, unknown>>) {
  const valueIn = valueByPlace(def, props);
  return (html: string) => {
    if (!html.includes(HOLE_ATTRIBUTE)) return [];
    return [...html.matchAll(OPENING_TAG)].flatMap(([, tag = "", text = ""]) => {
      if (!Object.hasOwn(HOLE_TAGS, tag) || !text.includes(HOLE_ATTRIBUTE)) return [];
      const attributes = attributesIn(text);
      const name = attributeOf(attributes, HOLE_ATTRIBUTE);
      if (name === undefined) return [];
      const kind = HOLE_TAGS[tag as keyof typeof HOLE_TAGS];
      const enlarges = attributeOf(attributes, BEHAVIOUR_ATTRIBUTE) === "lightbox";
      return [{ kind, value: valueIn(name, kind), enlarges }];
    });
  };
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
  def: DrawnFields,
  props: Readonly<Record<string, unknown>>,
): "values" | "empty" | undefined {
  const placedIn = placesOf(def, props);
  const placed = placedIn(html);
  // What a website has of it: neither what's in a button that goes nowhere, nor a place in one. And
  // no carousel's arrows, which are nothing to show by themselves.
  const shown = withoutDeadButtons(withoutControls(html));
  let length = html.length;
  for (const { kind, value, enlarges } of placed) {
    if (value === undefined) continue;
    const written = typeof value === "string" ? value.length : JSON.stringify(value).length;
    length += enlarges ? 2 * written + ENLARGE_LENGTH : written;
    if (kind === "media") length += PICTURE_LENGTH;
  }
  for (const { name } of ownPartsIn(html)) length += FRAME_LENGTHS[name] ?? 0;
  if (length > OWN_FILLED_MAX) return "values";
  if (!isEmpty(shown)) return undefined;
  return isFilled(shown === html ? placed : placedIn(shown)) ? undefined : "empty";
}

/** Whether a picture or a text goes in one of `placed`: a link's words are the component's own. */
const isFilled = (placed: ReturnType<ReturnType<typeof placesOf>>): boolean =>
  placed.some(({ kind, value }) => kind !== "link" && value !== undefined);

/**
 * Webforge's scripts that a website needs for `html`, what an element of `def` with `props` drew,
 * cleaned (#2164): those of what it shows, not of a picture that isn't chosen.
 */
export function behavioursIn(
  html: string,
  def: DrawnFields,
  props: Readonly<Record<string, unknown>>,
): readonly OwnBehaviour[] {
  const asked = new Set(ownPartsIn(html).map(({ name }) => name));
  const enlarges =
    asked.has("lightbox") &&
    placesOf(def, props)(html).some(({ enlarges, value }) => enlarges && value !== undefined);
  return [
    ...(enlarges ? (["lightbox"] as const) : []),
    ...(["carousel", "tabs"] as const).filter((name) => asked.has(name)),
  ];
}

/** A main heading in cleaned HTML, and what's in it. */
const MAIN_HEADING = /<h1(?:\s[^>]*)?>([\s\S]*?)<\/h1>/gi;

/**
 * How many main headings a website has of `html`, what an element of `def` with `props` drew,
 * cleaned: each `<h1>` with words or a picture in it, as an empty one is no heading of the page's.
 */
export function headingsShownIn(
  html: string,
  def: DrawnFields,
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
  def: DrawnFields,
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
  def: DrawnFields,
  drawing: OwnDrawing,
  props: Readonly<Record<string, unknown>>,
): OwnDrawingProblem | "empty" | undefined {
  const shown = cleanedDrawing(drawing);
  return "problem" in shown ? shown.problem : nothingIn(shown.html, def, props);
}
