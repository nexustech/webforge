import {
  COMPONENT_CONTRACT,
  type ComponentPlace,
  type ComponentProblem,
  type ComponentProblemCode,
  componentProblem,
  isProblemError,
  worstProblems,
} from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { CheckResult } from "../../shared/ipc/components.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { createTurns } from "../in-turn.js";
import type { ComponentView, ReadOutcome } from "./component-view.js";
import { ALONE_MS } from "./shared-view.js";

/** What it needs of a view, which only this check runs anything in. */
type ReadView = Omit<ComponentView, "draw">;

/** What {@link createComponentCheck} works with. */
export type ComponentCheckDeps = {
  readonly compiler: Pick<ComponentCompiler, "compile">;
  /** Makes a view, which starts at once. */
  readonly makeView: () => ReadView;
  /** Whether a view may start: the editor's window is open, and Webforge isn't quitting. */
  readonly mayStart: () => boolean;
};

/** Checks a component's source; see {@link createComponentCheck}. */
export type ComponentCheck = {
  /** Checks `source`, in its turn. Never rejects. */
  check(source: string): Promise<CheckResult>;
  /** Ends every check asked for so far, answered `closed`. */
  stop(): void;
};

const failed = (reason: "start" | "closed" | "unknown"): CheckResult => ({
  status: "failed",
  reason,
});

/** `problems` as an answer, once one of them is an error; undefined while there are only warnings. */
const refusedFor = (problems: readonly ComponentProblem[]): CheckResult | undefined =>
  problems.some(isProblemError)
    ? { status: "refused", problems: worstProblems(problems) }
    : undefined;

/** What reading the description came to, where it's the code's doing: a problem's code. */
const UNREAD = {
  threw: "threw",
  "not-a-component": "not-a-component",
  // It gave something with no JSON, a field that holds itself.
  "not-json": "definition",
  "too-large": "fields-too-long",
} as const satisfies Record<
  Exclude<Extract<ReadOutcome, { status: "unread" }>["reason"], "load">,
  ComponentProblemCode
>;

/** What ended a view: the code's doing, or Webforge's own. `main-memory` may be anyone's. */
const LOST = {
  timeout: "timeout",
  memory: "memory",
  crash: "crash",
  broken: "crash",
} as const satisfies Partial<Record<string, ComponentProblemCode>>;

const isLostByCode = (end: string): end is keyof typeof LOST => Object.hasOwn(LOST, end);

/**
 * Checks a component's source before it's added to a site (C8, #2166, ADR 0028 point 8), for whoever
 * asks: a file to import, the code view, an AI's tool.
 *
 * 1. **The code is read** as it's compiled: its syntax, what it imports, what it reaches for.
 *    Nothing runs, and code refused here never does.
 * 2. **It's run once, to say what it is:** its name, its fields and what they start with.
 *
 * **It may run code nobody has confirmed** (the product owner, 29 Dec 2026), so:
 *
 * - it runs in a hidden view of its own, sealed as every one is, and ended with the check, so
 *   whatever it does there touches no other component;
 * - what it says goes to whoever asked, and is kept nowhere here;
 * - **it's no trust:** the check neither reads nor adds to the code trusted on this computer, so a
 *   component that passed is still drawn only once confirmed.
 *
 * Checks take turns, so there's one such view at most. A source that hangs the compiler holds up
 * the canvas's compiles while it does, and no longer.
 */
export function createComponentCheck({
  compiler,
  makeView,
  mayStart,
}: ComponentCheckDeps): ComponentCheck {
  const inTurn = createTurns();
  /** The checks asked for since the last {@link ComponentCheck.stop}, and the view of the one under way. */
  let run: { stopped: boolean; view?: ReadView | undefined } = { stopped: false };

  /** Runs `code` to read what it says of itself, in a view of its own. */
  const read = async (source: string, code: string, mine: typeof run): Promise<ReadOutcome> => {
    const view = makeView();
    mine.view = view;
    try {
      return await view.read({ module: sha256(source), code }, ALONE_MS);
    } finally {
      mine.view = undefined;
      view.end();
    }
  };

  const checkNow = async (source: string, mine: typeof run): Promise<CheckResult> => {
    const isClosed = () => mine.stopped || !mayStart();
    if (isClosed()) return failed("closed");
    let compiled = await compiler.compile(source);
    // Once more, in a new process: the first may have been slow for another reason.
    if (compiled.type === "component-failed" && compiled.again && !isClosed()) {
      compiled = await compiler.compile(source);
    }
    if (isClosed()) return failed("closed");
    if (compiled.type === "component-failed") {
      const { reason } = compiled;
      if (reason === "start") return failed("start");
      if (reason === "worker") return failed("unknown");
      return { status: "refused", problems: [componentProblem(reason)] };
    }
    const { found = [], places = [] } = compiled;
    if (compiled.type === "component-refused") {
      const refusals = compiled.refusals.map(({ reason, ...at }) => componentProblem(reason, at));
      return { status: "refused", problems: worstProblems([...refusals, ...found]) };
    }
    return refusedFor(found) ?? describe(source, compiled.code, found, places, mine);
  };

  /** The steps that run it: `found` is what the read of the code warns of. */
  const describe = async (
    source: string,
    code: string,
    found: readonly ComponentProblem[],
    places: readonly ComponentPlace[],
    mine: typeof run,
  ): Promise<CheckResult> => {
    const answer = await read(source, code, mine);
    // Its answer may have come just before.
    if (mine.stopped) return failed("closed");
    if (answer.status === "lost") {
      if (answer.end === "ended") return failed("closed");
      if (answer.end === "start") return failed("start");
      if (!isLostByCode(answer.end)) return failed("unknown");
      return refusedFor([...found, componentProblem(LOST[answer.end])]) ?? failed("unknown");
    }
    if (answer.status === "unread") {
      const { reason, ...error } = answer;
      if (reason === "load") return failed("unknown");
      const { line, details } = error;
      return (
        refusedFor([
          ...found,
          componentProblem(UNREAD[reason], {
            ...(line === undefined ? {} : { line }),
            ...(details === undefined ? {} : { details }),
          }),
        ]) ?? failed("unknown")
      );
    }
    // Loaded at the first check: main's start-up has no use for the catalogue (#892).
    const { readDefinition } = await import("@webforge/site-components/catalogue-data");
    const defined = readDefinition(answer.descriptor, places);
    if ("problems" in defined) {
      return refusedFor([...found, ...defined.problems]) ?? failed("unknown");
    }
    return {
      status: "passed",
      draft: { source, descriptor: defined.descriptor, contract: COMPONENT_CONTRACT },
      warnings: worstProblems(found),
    };
  };

  return {
    check: (source) => {
      const mine = run;
      return inTurn(() => checkNow(source, mine));
    },
    stop: () => {
      run.stopped = true;
      run.view?.end();
      run = { stopped: false };
    },
  };
}
