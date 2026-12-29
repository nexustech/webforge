import { OWN_DRAWING_CLASS, type OwnDrawingProblem } from "@webforge/model";
import type { ReactNode } from "react";
import type { ComponentDef } from "./component-def.js";
import { cleanedDrawing, isEmpty, nothingIn } from "./own-cleaned.js";
import { fillHoles, type PlacedElement } from "./own-fill.js";
import { BEHAVIOUR_ATTRIBUTE, withAttribute } from "./own-html.js";
import { withoutControls } from "./own-parts.js";
import type { StoredData } from "./stored-data.js";

/**
 * What lays that element out, on the canvas and the website alike, compiled with the classes in the
 * drawing. A part it fixes to the window (`fixed inset-0`) is placed by it instead
 * (`contain-layout`), and one larger than it is cut off (`overflow-clip`), so neither covers the
 * sections round it or takes their clicks. The margin leaves room for a shadow.
 */
export const OWN_DRAWING_CLASSES = [
  "relative",
  "isolate",
  "flow-root",
  "contain-layout",
  "overflow-clip",
  "[overflow-clip-margin:40px]",
] as const;

/** `html`, cleaned, with no place in it marked for one of Webforge's scripts, nor a carousel's arrows. */
const withoutParts = (html: string) =>
  withAttribute(withoutControls(html), BEHAVIOUR_ATTRIBUTE, () => undefined);

/** A drawing with its pictures, links and rich text, or why there's none, `empty` with nothing to show. */
export type FilledDrawing =
  /** `leftOut` when only the canvas has something to show, its hints: a website has none of it. */
  | { readonly html: string; readonly leftOut?: true }
  | { readonly problem: OwnDrawingProblem | "empty" };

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
  // A site's own component's fields are its descriptor's: the two types differ by `undefined` alone.
  const fields = def.fields as unknown as StoredData["fields"];
  const { defaults } = def;
  const nothing = nothingIn(shown.html, { fields, defaults }, element.values);
  if (nothing === "values") return { problem: "values" };
  const html = fillHoles(shown.html, def, element);
  if (isEmpty(html)) return { problem: "empty" };
  // A carousel's strip and buttons show, whatever is in it: with nothing in its slides, there's none.
  const bare = nothing === "empty" ? withoutParts(shown.html) : shown.html;
  if (bare !== shown.html && isEmpty(fillHoles(bare, def, element))) return { problem: "empty" };
  return nothing === undefined ? { html } : { html, leftOut: true };
}

/**
 * `shown` as an element of the page: a `<section>` for a section, as Webforge's own are, or a
 * `<div>`. It keeps what's in it to itself: its margins (`flow-root`), what it places
 * (`relative`) and what it stacks (`isolate`). `placed` is what places it on a short page
 * (`RenderContext.spareHeight`). Nothing where there is nothing to show.
 */
export function ownDrawingElement(
  shown: FilledDrawing | undefined,
  isSection: boolean,
  placed = "",
): ReactNode {
  if (shown === undefined || "problem" in shown) return null;
  const Root = isSection ? "section" : "div";
  return (
    <Root
      className={[OWN_DRAWING_CLASS, ...OWN_DRAWING_CLASSES, placed].join(" ").trimEnd()}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: cleaned, and filled by Webforge, in filledDrawing.
      dangerouslySetInnerHTML={{ __html: shown.html }}
    />
  );
}
