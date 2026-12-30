import {
  type ComponentProblem,
  DEFAULT_THEME,
  type OwnDrawing,
  unescapeHtml,
  worstProblems,
} from "@webforge/model";
import type { DrawingsCheck, StyleResources } from "@webforge/pipeline";
import { tagResources } from "@webforge/site-check";
import {
  classesIn,
  cleanedDrawing,
  nothingIn,
  OWN_DRAWING_MAX,
  openedIn,
  problemsFoundIn,
  stoppedBy,
  takenOutOf,
  worthSayingOf,
} from "@webforge/site-components";
import type { CheckTriedJob, OutcomeOf } from "../shared/export-worker-protocol.js";

/**
 * Reads what a component drew for its check (C8, #2166): what of it would never reach the website,
 * what stops it from showing there, and what's worth saying besides. All by the rules the canvas, a
 * build and Site Check go by, asked here with the classes compiled and the HTML read as a browser
 * does. A class can come to something else in another theme, so it's the default one that's asked.
 */
export async function checkTried(
  { source, fields, defaults, draws }: CheckTriedJob,
  checkDrawings: DrawingsCheck,
  styles: StyleResources,
): Promise<OutcomeOf<"check-tried">> {
  const def = { fields, defaults };
  const problems: ComponentProblem[] = [];
  const drawn: Record<string, OwnDrawing> = {};
  const problemFound = problemsFoundIn(source);
  const add = (...found: Parameters<typeof problemFound>) => {
    problems.push(...problemFound(...found));
  };
  const known: Parameters<typeof takenOutOf>[1] = new Map();
  draws.forEach(({ html, when }, index) => {
    // First, or reading it would be what takes too long.
    if (html.length > OWN_DRAWING_MAX) {
      add({ code: "drawing-too-long" }, when);
      return;
    }
    for (const { name, attributes } of openedIn(html)) {
      for (const { url } of tagResources(name, attributes))
        add({ code: "address", name: url }, when);
    }
    for (const found of takenOutOf(html, known)) add(found, when);
    drawn[index] = { html };
  });
  const checked = await checkDrawings(drawn, DEFAULT_THEME, styles);

  /** Whether each draw that should show something does. */
  const shows: boolean[] = [];
  draws.forEach(({ html, props, when }, index) => {
    const drawing = drawn[index];
    const kept = checked[index];
    if (drawing === undefined || kept === undefined) return;
    const isStopped = (given: OwnDrawing): given is Extract<OwnDrawing, { problem: unknown }> => {
      const found = "problem" in given ? stoppedBy(given.problem, html) : undefined;
      if (found !== undefined) add(found, when);
      return "problem" in given;
    };
    const cleaned = cleanedDrawing(drawing);
    if (isStopped(cleaned)) return;
    const shown = cleanedDrawing(kept);
    if (isStopped(shown)) return;
    const left = classesIn(shown.html);
    for (const name of classesIn(cleaned.html)) {
      if (!left.has(name)) add({ code: "class-page", name: unescapeHtml(name) }, when);
    }
    for (const found of worthSayingOf(html, shown.html)) add(found, when);
    const nothing = nothingIn(shown.html, def, props);
    if (nothing === "values") add({ code: "filled-too-long" }, when);
    // With nothing in its fields, it may well show nothing.
    if (when !== "emptied") shows.push(nothing !== "empty");
  });
  if (shows.length > 0 && !shows.includes(true)) {
    add({ code: "empty" });
  }
  return { type: "tried-checked", problems: worstProblems(problems) };
}
