import type { OwnDrawing, OwnDrawingProblem } from "@webforge/model";
import { OWN_DRAWING_MAX } from "@webforge/site-components/catalogue-data";
import type { DrawFailure, DrawResult } from "./ipc/components.js";

/**
 * What an answer without a drawing says of the component, or undefined where it says nothing of
 * it: Webforge couldn't draw just then, and it's worth asking again. The canvas, a build and Site
 * Check all go by this one list (C5, #2163).
 */
const PROBLEMS = {
  newer: "newer",
  definition: "code",
  compile: "code",
  load: "code",
  "not-a-component": "code",
  failing: "code",
  threw: "values",
  "too-large": "values",
  stopped: undefined,
  start: undefined,
  closed: undefined,
  unknown: undefined,
  "no-site": undefined,
  "stale-session": undefined,
} as const satisfies Record<DrawFailure, OwnDrawingProblem | undefined>;

/** Whether it hung or crashed, by itself: a busy computer can do that to a sound one. */
export const hasDied = (result: DrawResult): boolean =>
  result.status === "failed" && result.reason === "failing";

/** For every element whose component's code isn't trusted here: one object, to compare with. */
export const UNTRUSTED: OwnDrawing = { problem: "untrusted" };

/**
 * `result` as it's shown and built, or undefined for a passing fault, which says nothing of the
 * component. A new object each time but {@link UNTRUSTED}: what it's cleaned to is kept by it.
 */
export function drawingOf(result: DrawResult): OwnDrawing | undefined {
  if (result.status === "drawn") {
    // One too long is never shown, so only that is kept of it.
    return result.html.length > OWN_DRAWING_MAX ? { problem: "values" } : { html: result.html };
  }
  if (result.status === "untrusted") return UNTRUSTED;
  const problem = PROBLEMS[result.reason];
  return problem === undefined ? undefined : { problem };
}
