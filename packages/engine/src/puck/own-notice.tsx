import { t } from "@webforge/i18n";
import { cleanedDrawing, type OwnDrawing } from "@webforge/site-components";
import type { ReactNode } from "react";
import { NOT_READY_CLASS } from "./puck-dom.js";

type Problem = Extract<ReturnType<typeof cleanedDrawing>, { readonly problem: unknown }>["problem"];

/** What the notice says for each reason a component has nothing to show. */
const WORDS = {
  untrusted: "canvas.own.untrusted",
  values: "canvas.own.values",
  code: "canvas.own.code",
  newer: "puck.canvas.unknownElement",
  empty: "canvas.own.empty",
} as const satisfies Record<Problem, string>;

/**
 * What the canvas shows in the place of an element of the site's own component `name` with
 * nothing to show (C1, C4): why, in a box to select it, move it or delete it by. Undefined for one
 * whose `drawing` shows. Canvas only: a build never draws it.
 */
export function ownNotice(name: string, drawing: OwnDrawing | undefined): ReactNode | undefined {
  const shown = drawing === undefined ? undefined : cleanedDrawing(drawing);
  if (shown !== undefined && !("problem" in shown)) return undefined;
  const words = shown === undefined ? "canvas.notReady" : WORDS[shown.problem];
  return <div className={NOT_READY_CLASS}>{t(words, { name })}</div>;
}
