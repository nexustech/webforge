import type { SiteText } from "@webforge/i18n/site-text";
import { escapeHtml, plainText, unescapeHtml } from "@webforge/model";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TextAroundIs, textAroundKey } from "./box-text.js";
import { carouselFrame } from "./carousel-frame.js";
import { classesIn, heardIn, isImportant, partsOfClass } from "./own-html.js";
import { type OwnPart, ownPartsIn, said } from "./own-parts.js";
import { tabPanel, tabsFrame } from "./tabs-frame.js";
import { givenText, onEveryDevice } from "./text-around.js";

// Webforge's own markup round the carousels and tabs a component of the site's own marked (#2164):
// what its scripts read, as Webforge's own Carousel and Tabs draw it.

/**
 * The text round them as what's drawn in the page's text colour by itself takes it: another colour,
 * so it takes that of the text round it. A component's own classes can colour that, which only the
 * browser knows.
 */
const TEXT_ROUND = textAroundKey(
  onEveryDevice(givenText({ text: "neutral-content", on: "neutral", by: "frame" })),
);

/** Where a component's own HTML goes in what's drawn: no component's HTML has a tag so named. */
const PLACE = "wf-place";

/** `drawn` as HTML, in the pieces that go before, between and after the {@link PLACE}s in it. */
const piecesOf = (drawn: ReactNode): string[] =>
  renderToStaticMarkup(<TextAroundIs around={TEXT_ROUND}>{drawn}</TextAroundIs>).split(
    `<${PLACE}></${PLACE}>`,
  );

/** A class that sets how wide a slide is, on every device. */
const WIDTH = /^!?(?:basis|w|size)-/;

/**
 * Whether the class `name` could hide an arrow's focus, or make it too small to press (WCAG 2.4.7,
 * 2.5.8): any outline or least size, and a shadow or a ring that would win over the focus's own. Those
 * that would whatever it's on are gone already (`withPartsReady`).
 */
function isAgainstArrows(name: string): boolean {
  const utility = partsOfClass(name)?.utility ?? "";
  return (
    /^-?\[?(?:outline|min-)/.test(utility) ||
    (isImportant(name) && /^\[?(?:box-)?(?:shadow|ring|inset-(?:shadow|ring))/.test(utility))
  );
}

const classesOf = (part: OwnPart): string[] =>
  said(part, "class")
    .split(" ")
    .filter((name) => name !== "");

/**
 * The arrow `part`, holding `inner`: named by its words, or by what it does when it has none that a
 * screen reader hears on every device.
 */
function arrowTag(part: OwnPart, inner: string, siteText: SiteText): string {
  const classes = [...classesOf(part).filter((name) => !isAgainstArrows(name)), ...ARROW_CLASSES];
  const own = said(part, "aria-label").trim();
  const isNamed = own !== "" || /[\p{L}\p{N}]/u.test(plainText(heardIn(inner)));
  const does =
    part.name === "next" ? siteText("siteText.nextSlide") : siteText("siteText.previousSlide");
  const label = isNamed ? own : does;
  return [
    `<button type="button" class="${escapeHtml(classes.join(" "))}" data-wf-carousel-${part.name}=""`,
    label === "" ? "" : ` aria-label="${escapeHtml(label)}"`,
    ">",
  ].join("");
}

/**
 * What each arrow of a component's own has: large enough, pressed over the slides, its focus seen.
 * That's a white ring in a black one, as Webforge doesn't know the arrow's colour or what's behind
 * it: one of the two shows on any.
 */
const ARROW_CLASSES = [
  "pointer-events-auto",
  "min-h-8",
  "min-w-8",
  "cursor-pointer",
  "focus-visible:opacity-100!",
  "focus-visible:outline-2",
  "focus-visible:outline-offset-0",
  "focus-visible:outline-white",
  "focus-visible:shadow-[0_0_0_4px_black]!",
];

/**
 * What to write in `html`, cleaned, in place of the tags of its carousels and tabs, by where each
 * tag starts. `id` is the element's, which the panels' are made of. `stacked` for the canvas, which
 * runs no script.
 */
export function framesIn(
  html: string,
  {
    id,
    siteText,
    stacked,
  }: { readonly id: string; readonly siteText: SiteText; readonly stacked: boolean },
): ReadonlyMap<number, string> {
  const written = new Map<number, string>();
  /** Writes `before` in place of the opening tag of `part`, and `after` of the closing one. */
  const write = (part: OwnPart, before = "", after = "") => {
    written.set(part.start, before);
    written.set(part.close, after);
  };
  let panels = 0;
  const mark = createElement(PLACE);

  const carousel = (part: OwnPart) => {
    const own = part.parts.find(({ name }) => name === "carousel-controls");
    const arrows = new Set(
      own?.parts.flatMap(({ name }) => (name === "next" || name === "previous" ? [name] : [])),
    );
    const seconds = part.options.find((each) => each.startsWith("autoplay-"))?.slice(9);
    const pieces = piecesOf(
      carouselFrame({
        label: said(part, "aria-label").trim() || siteText("siteText.slides"),
        siteText,
        className: classesOf(part).join(" "),
        dots: part.options.includes("dots-above")
          ? "above"
          : part.options.includes("dots-under")
            ? "under"
            : "none",
        change: part.options.includes("fade") ? "fade" : "slide",
        autoplayMs: seconds === undefined ? undefined : Number(seconds) * 1000,
        controls: own === undefined ? undefined : { arrows, children: mark },
        stacked,
        children: mark,
      }),
    );
    write(part, pieces[0], pieces.at(-1));
    if (own !== undefined) write(own, "", pieces[1]);
  };

  for (const part of ownPartsIn(html)) {
    switch (part.name) {
      case "carousel":
        carousel(part);
        break;
      case "slide": {
        const classes = classesOf(part);
        const width = classes.some((name) => WIDTH.test(name)) ? "" : "basis-full ";
        const all = [`min-w-0 shrink-0 ${width}snap-start`, ...classes].join(" ");
        write(part, `<div class="${escapeHtml(all)}">`, "</div>");
        break;
      }
      case "next":
      case "previous":
        written.set(part.start, arrowTag(part, html.slice(part.inside, part.close), siteText));
        break;
      case "tabs": {
        const className = classesOf(part).join(" ");
        const children = <div className="space-y-8">{mark}</div>;
        write(part, ...piecesOf(tabsFrame({ className, children })));
        break;
      }
      case "tab": {
        const [before, between, after] = piecesOf(
          tabPanel({
            id: `tab-${id}-${++panels}`,
            label: mark,
            labelAs: "p",
            children: <div className={["space-y-4", ...classesOf(part)].join(" ")}>{mark}</div>,
          }),
        );
        write(part, before, after);
        const [label] = part.parts;
        if (label !== undefined) write(label, "", between);
        break;
      }
    }
  }
  return written;
}

/**
 * The classes Webforge puts in `html`, cleaned, round its carousels and tabs, which no drawing has:
 * the canvas's styles are compiled for them with the drawing's own.
 */
export const frameClasses = (html: string): string[] =>
  [
    ...classesIn(
      [...framesIn(html, { id: "", siteText: () => "", stacked: true }).values()].join(""),
    ),
  ].map(unescapeHtml);
