import {
  type ComponentProblem,
  type ComponentProblemCode,
  isProblemError,
  worstProblems,
} from "@webforge/model";
import type { FoundInTypes } from "./type-check.js";

/** What the check says of code it can't read: what TypeScript makes of that is a guess. */
const UNREAD: ReadonlySet<ComponentProblemCode> = new Set([
  "too-long",
  "syntax",
  "too-complex",
  "tags",
]);

/** Whether `problems` say the code can't be read, so its types say nothing. */
export const isUnread = (problems: readonly ComponentProblem[]): boolean =>
  problems.some(({ code }) => UNREAD.has(code));

/** A problem's own name, whichever lines and draws have it. */
const sameKey = ({ code, field, name }: ComponentProblem) => JSON.stringify([code, field, name]);

/** The lines that have `problem`; none for one that's on no line. */
const linesOf = ({ line, alsoOn = [] }: ComponentProblem): readonly number[] =>
  line === undefined ? [] : [line, ...alsoOn];

/** `problem`, on `lines` instead, each of them certain. */
function onLines(
  { line: _line, alsoOn: _alsoOn, guessed: _guessed, ...about }: ComponentProblem,
  [line, ...alsoOn]: readonly number[],
): ComponentProblem {
  if (line === undefined) return about;
  return alsoOn.length === 0 ? { ...about, line } : { ...about, line, alsoOn };
}

/**
 * What a check `told` of a component, and what its `types` say (#2167), as one list in which each
 * fault is told once:
 *
 * - **A name that isn't there, found by both,** is on TypeScript's lines where the check could only
 *   look for the name in the code.
 * - **A line with an error on it** has nothing more said of it: both are likely the one mistake.
 * - **Code that can't be read** has nothing said of its types.
 * - **Its description** is read by the whole check. Where that didn't run, its types' word is all
 *   there is.
 */
export function withTypes(
  told: readonly ComponentProblem[],
  types: FoundInTypes,
  { descriptionRead }: { readonly descriptionRead: boolean },
): readonly ComponentProblem[] {
  if (isUnread(told)) return told;
  const typed = [...types.found, ...(descriptionRead ? [] : types.inDescription)];
  const exact = new Map(typed.map((problem) => [sameKey(problem), problem]));
  const lined = told.map((problem) => {
    const same = problem.guessed ? exact.get(sameKey(problem)) : undefined;
    return same === undefined ? problem : onLines(problem, linesOf(same));
  });
  const errorLines = new Set(told.filter(isProblemError).flatMap(linesOf));
  const beside = typed.flatMap((problem) => {
    const lines = linesOf(problem);
    const left = lines.filter((line) => !errorLines.has(line));
    return lines.length > 0 && left.length === 0 ? [] : [onLines(problem, left)];
  });
  return worstProblems([...lined, ...beside]);
}
