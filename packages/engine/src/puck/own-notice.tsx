import { t } from "@webforge/i18n";
import type { ComponentDef, FilledDrawing } from "@webforge/site-components";
import type { ReactNode } from "react";
import { NOT_READY_CLASS } from "./puck-dom.js";

type Problem = Extract<FilledDrawing, { readonly problem: unknown }>["problem"];

/** What the notice says for each reason a component has nothing to show. */
const WORDS = {
  untrusted: "canvas.own.untrusted",
  values: "canvas.own.values",
  code: "canvas.own.code",
  newer: "puck.canvas.unknownElement",
  "loose-list-item": "canvas.own.looseListItem",
  "loose-table-part": "canvas.own.looseTablePart",
  "loose-in-table": "canvas.own.looseInTable",
  "too-many-classes": "canvas.own.tooManyClasses",
  "unknown-behaviour": "canvas.own.unknownBehaviour",
  "misplaced-part": "canvas.own.misplacedPart",
  empty: "canvas.own.empty",
} as const satisfies Record<Problem, string>;

/** What it says instead for one with no fields: nothing in the Edit panel can change what it shows. */
const WORDS_WITHOUT_FIELDS = {
  ...WORDS,
  values: "canvas.own.code",
  empty: "canvas.own.emptyFixed",
} as const satisfies Record<Problem, string>;

/**
 * What the canvas shows in the place of an element of the site's own component `def`
 * with nothing to show (C1, C4): why, in a box to select it, move it or delete it by. Undefined for one
 * that shows. Canvas only: a build never draws it.
 */
export function ownNotice(
  def: ComponentDef,
  shown: FilledDrawing | undefined,
): ReactNode | undefined {
  if (shown !== undefined && !("problem" in shown)) return undefined;
  const reasons = Object.keys(def.fields).length > 0 ? WORDS : WORDS_WITHOUT_FIELDS;
  const words = shown === undefined ? "canvas.notReady" : reasons[shown.problem];
  return <div className={NOT_READY_CLASS}>{t(words, { name: def.label })}</div>;
}
