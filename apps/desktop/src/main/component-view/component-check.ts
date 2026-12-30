import {
  COMPONENT_CONTRACT,
  type ComponentDraft,
  type ComponentPlace,
  type ComponentProblem,
  type ComponentProblemCode,
  componentProblem,
  isKeyOf,
  isProblemError,
  type ProblemWhen,
  worstProblems,
} from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { CheckResult } from "../../shared/ipc/components.js";
import type { CanvasStyles } from "../canvas-css.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { createTurns } from "../in-turn.js";
import type {
  COMPONENTS_DOING,
  ComponentView,
  ReadOutcome,
  TryOutcome,
  ViewEnd,
} from "./component-view.js";
import { ALONE_MS } from "./shared-view.js";

/** What it needs of a view, which only this check runs anything in. */
type CheckView = Omit<ComponentView, "draw">;

/** What {@link createComponentCheck} works with. */
export type ComponentCheckDeps = {
  readonly compiler: Pick<ComponentCompiler, "compile">;
  /** Makes a view, which starts at once. */
  readonly makeView: () => CheckView;
  /** Reads what it drew, in the worker that has the styles; undefined where that gave no answer. */
  readonly checkTried: CanvasStyles["checkTried"];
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

/** The answer for `problems`, one of them an error. */
const refused = (problems: readonly ComponentProblem[]): CheckResult => ({
  status: "refused",
  problems: worstProblems(problems),
});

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

/** What ended a view, where that's the code's doing. */
const LOST = {
  timeout: "timeout",
  memory: "memory",
  crash: "crash",
  broken: "crash",
} as const satisfies Record<(typeof COMPONENTS_DOING)[number], ComponentProblemCode>;

/** What came of drawing it, where that's the code's doing: a problem's code. */
const UNTRIED = {
  threw: "threw",
  "too-large": "drawing-too-long",
} as const satisfies Partial<
  Record<Extract<TryOutcome, { status: "untried" }>["reason"], ComponentProblemCode>
>;

/** A name the code uses that isn't there, by what it's a name of. */
const MISSING = {
  field: "no-such-field",
  option: "no-such-option",
  needed: "option-needed",
} as const satisfies Record<
  Extract<TryOutcome, { status: "tried" }>["missing"][number]["what"],
  ComponentProblemCode
>;

/** What the steps that run a component go by. */
type Run = {
  readonly source: string;
  readonly code: string;
  /** What the read of the code warns of. */
  readonly found: readonly ComponentProblem[];
  readonly places: readonly ComponentPlace[];
  readonly view: CheckView;
  readonly isStopped: () => boolean;
};

/**
 * Checks a component's source before it's added to a site (C8, #2166, ADR 0028 point 8), for whoever
 * asks: a file to import, the code view, an AI's tool.
 *
 * 1. **The code is read** as it's compiled: its syntax, what it imports, what it reaches for.
 *    Nothing runs, and code refused here never does.
 * 2. **It's run, to say what it is:** its name, its fields and what they start with.
 * 3. **It's drawn,** as a new one starts, and as one with other values would be (`triedDraws`), and
 *    what it drew is read by the rules the canvas and a build go by.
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
  checkTried,
  mayStart,
}: ComponentCheckDeps): ComponentCheck {
  const inTurn = createTurns();
  /** The checks asked for since the last {@link ComponentCheck.stop}, and the view of the one under way. */
  let run: { stopped: boolean; view?: CheckView | undefined } = { stopped: false };

  /** Runs a component that's been read, in a view of its own, which ends with it. */
  const inView = async (
    mine: typeof run,
    given: Pick<Run, "source" | "code" | "found" | "places">,
  ) => {
    const view = makeView();
    mine.view = view;
    try {
      return await runIt({ ...given, view, isStopped: () => mine.stopped });
    } finally {
      mine.view = undefined;
      view.end();
    }
  };

  /** The answer for a view that went, with what was `found` before it did. */
  const lost = (end: ViewEnd, found: readonly ComponentProblem[], when?: ProblemWhen) => {
    // Webforge quitting closes a view too, which is nobody's doing.
    if (end === "ended" || !mayStart()) return failed("closed");
    if (end === "start") return failed("start");
    if (!isKeyOf(LOST, end)) return failed("unknown");
    return refused([...found, componentProblem(LOST[end], { when })]);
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
      return refused([componentProblem(reason)]);
    }
    const { found = [], places = [] } = compiled;
    if (compiled.type === "component-refused") {
      const refusals = compiled.refusals.map(({ reason, ...at }) => componentProblem(reason, at));
      return refused([...refusals, ...found]);
    }
    return found.some(isProblemError)
      ? refused(found)
      : inView(mine, { source, code: compiled.code, found, places });
  };

  /** The steps that run it. */
  const runIt = async (its: Run): Promise<CheckResult> => {
    const { source, code, found, places, view, isStopped } = its;
    const answer = await view.read({ module: sha256(source), code }, ALONE_MS);
    // Its answer may have come just before.
    if (isStopped()) return failed("closed");
    if (answer.status === "lost") return lost(answer.end, found);
    if (answer.status === "unread") {
      const { reason, line, details } = answer;
      if (reason === "load") return failed("unknown");
      return refused([...found, componentProblem(UNREAD[reason], { line, details })]);
    }
    // Loaded at the first check: main's start-up has no use for the catalogue (#892).
    const { readDefinition } = await import("@webforge/site-components/catalogue-data");
    const defined = readDefinition(answer.descriptor, places);
    return "problems" in defined
      ? refused([...found, ...defined.problems])
      : drawIt(its, defined.descriptor);
  };

  /** Draws it, as its description says it can be, and reads what it drew. */
  const drawIt = async (
    { source, code, found, view, isStopped }: Run,
    descriptor: ComponentDraft["descriptor"],
  ): Promise<CheckResult> => {
    const { drawnValues, problemsFoundIn, triedDraws } = await import(
      "@webforge/site-components/catalogue-data"
    );
    const module = sha256(source);
    const problemFound = problemsFoundIn(source);
    const problems = [...found];
    const draws: Parameters<typeof checkTried>[0]["draws"] = [];
    for (const { props, when } of triedDraws(descriptor)) {
      const values = drawnValues(descriptor, props);
      const tried = await view.tryOut({ module, code, values }, ALONE_MS);
      if (isStopped()) return failed("closed");
      // The first that hangs is enough: each could take as long.
      if (tried.status === "lost") return lost(tried.end, problems, when);
      if (tried.status === "untried") {
        const { reason, line, details } = tried;
        // It loaded, and is a component, or its description wasn't read.
        if (!isKeyOf(UNTRIED, reason)) return failed("unknown");
        problems.push(componentProblem(UNTRIED[reason], { line, details, when }));
        continue;
      }
      draws.push({ html: tried.html, props, when });
      for (const { what, name, of } of tried.missing) {
        problems.push(...problemFound({ code: MISSING[what], name, field: of }, when));
      }
    }
    const { fields, defaults } = descriptor;
    const read = await checkTried({ source, fields, defaults, draws });
    if (isStopped()) return failed("closed");
    if (read === undefined) return failed(mayStart() ? "unknown" : "closed");
    problems.push(...read);
    return problems.some(isProblemError)
      ? refused(problems)
      : {
          status: "passed",
          draft: { source, descriptor, contract: COMPONENT_CONTRACT },
          warnings: worstProblems(problems),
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
