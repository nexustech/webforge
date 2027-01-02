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
import type { CheckResult, TypesAsked } from "../../shared/ipc/components.js";
import type { CanvasStyles } from "../canvas-css.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { createTurns, type Turns } from "../in-turn.js";
import { unlessStopped } from "../unless-stopped.js";
import type {
  COMPONENTS_DOING,
  ComponentView,
  ReadOutcome,
  TryOutcome,
  ViewEnd,
} from "./component-view.js";
import { ALONE_MS } from "./shared-view.js";
import type { TypeCheck } from "./type-check.js";
import { isUnread, withTypes } from "./with-types.js";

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
  /** Its turns, which the drawing of an AI's draft takes too (`draft-drawing.ts`). */
  readonly inTurn: Turns;
  /** Checks its types, for whoever asks for them (#2167). */
  readonly typeCheck: Pick<TypeCheck, "check">;
};

/** Checks a component's source; see {@link createComponentCheck}. */
export type ComponentCheck = {
  /**
   * Checks `source`, in its turn, until `cancelled`, which answers `closed`, with its `types` if
   * they're asked for. Never rejects.
   */
  check(source: string, cancelled?: AbortSignal, types?: TypesAsked): Promise<CheckResult>;
  /** Ends every check asked for so far, answered `closed`. */
  stop(): void;
};

const failed = (reason: "start" | "closed" | "unknown") =>
  ({ status: "failed", reason }) as const satisfies CheckResult;

/** The answer for `problems`, one of them an error. */
const refused = (problems: readonly ComponentProblem[]) =>
  ({ status: "refused", problems: worstProblems(problems) }) as const satisfies CheckResult;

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

/**
 * `problems` with the clock said once (#3184): where a draw asked for the date or time, an effect that
 * does too, on one of `clockEffects`, is the same mistake. Any other effect is another one.
 */
function clockOnce(
  problems: readonly ComponentProblem[],
  clockEffects: readonly number[],
): readonly ComponentProblem[] {
  if (clockEffects.length === 0 || !problems.some(({ code }) => code === "clock")) return problems;
  return problems.flatMap((problem) => {
    if (problem.code !== "effect" || problem.line === undefined) return [problem];
    const lines = [problem.line, ...(problem.alsoOn ?? [])].filter(
      (line) => !clockEffects.includes(line),
    );
    return lines.length === 0 ? [] : [componentProblem("effect", { lines, name: problem.name })];
  });
}

/** What the steps that run a component go by. */
type Run = {
  readonly source: string;
  readonly code: string;
  /** What the read of the code warns of. */
  readonly found: readonly ComponentProblem[];
  readonly places: readonly ComponentPlace[];
  /** The lines of its effects that ask for the present date or time. */
  readonly clockEffects: readonly number[];
  readonly view: CheckView;
  /** It's no longer wanted: its import was cancelled, or its site or the window closed. */
  readonly stopped: AbortSignal;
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
 *
 * **Its types are checked only where they're asked for** (#2167), beside the rest, and told in the one
 * list. Asked for alone, the code is read and its types checked, in no turn, and nothing of it runs.
 *
 * **One that's cancelled gives up its turn at once** (#3157), and its view goes with it. Its compile
 * and the reading of what it drew run on, as the canvas shares what does them: the next check waits
 * for either only when it gets that far, 5 seconds and the compiler's restart at most, or 10.
 */
export function createComponentCheck({
  compiler,
  makeView,
  checkTried,
  mayStart,
  inTurn,
  typeCheck,
}: ComponentCheckDeps): ComponentCheck {
  /**
   * The readings take turns of their own, as a cancelled check's runs on: two at once in the worker,
   * and the one that ran out of time would end the other. Each one's time starts as it's sent, so at
   * its turn. The canvas's own work there takes no turn, as before: a style compile that goes with a
   * reading is tried again (`canvas-css.ts`). A check waits here in its turn, and no reading waits
   * for a check's.
   */
  const readInTurn = createTurns();
  /** Ends the checks asked for since the last {@link ComponentCheck.stop}. */
  let all = new AbortController();

  /** Runs a component that's been read, in a view of its own, which ends with it. */
  const inView = async (given: Omit<Run, "view">) => {
    const { stopped } = given;
    const view = makeView();
    const end = () => view.end();
    stopped.addEventListener("abort", end, { once: true });
    try {
      return await runIt({ ...given, view });
    } finally {
      stopped.removeEventListener("abort", end);
      if (!stopped.aborted) end();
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

  /** What reading `source` as it's compiled gives, or why there's no reading it: nothing runs. */
  const readCode = async (source: string, stopped: AbortSignal) => {
    const isClosed = () => stopped.aborted || !mayStart();
    if (isClosed()) return failed("closed");
    const compile = () => unlessStopped(compiler.compile(source), stopped);
    let compiled = await compile();
    // Once more, in a new process: the first may have been slow for another reason.
    if (compiled?.type === "component-failed" && compiled.again && !isClosed()) {
      compiled = await compile();
    }
    if (compiled === undefined || isClosed()) return failed("closed");
    if (compiled.type === "component-failed") {
      const { reason } = compiled;
      if (reason === "start") return failed("start");
      if (reason === "worker") return failed("unknown");
      return refused([componentProblem(reason)]);
    }
    const { found = [], places = [], clockEffects = [] } = compiled;
    if (compiled.type === "component-refused") {
      const refusals = compiled.refusals.map(({ reason, ...at }) => componentProblem(reason, at));
      return refused([...refusals, ...found]);
    }
    if (found.some(isProblemError)) return refused(found);
    return { status: "compiled", code: compiled.code, found, places, clockEffects } as const;
  };

  const checkNow = async (source: string, stopped: AbortSignal): Promise<CheckResult> => {
    const read = await readCode(source, stopped);
    if (read.status !== "compiled") return read;
    const { status: _status, ...its } = read;
    const answer = await inView({ source, ...its, stopped });
    // Whatever step it was cancelled at, or between two: it's no verdict.
    return stopped.aborted ? failed("closed") : answer;
  };

  /** The steps that run it. */
  const runIt = async (its: Run): Promise<CheckResult> => {
    const { source, code, found, places, view } = its;
    const answer = await view.read({ module: sha256(source), code }, ALONE_MS);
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
    { source, code, found, clockEffects, view, stopped }: Run,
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
      // The first that hangs is enough: each could take as long.
      if (tried.status === "lost") return lost(tried.end, clockOnce(problems, clockEffects), when);
      if (tried.clock !== undefined) {
        const lines = tried.clock.toSorted((a, b) => a - b);
        problems.push(componentProblem("clock", { lines, when }));
      }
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
    const reading = readInTurn(() => checkTried({ source, fields, defaults, draws }), {
      signal: stopped,
      answer: () => undefined,
    });
    const read = await unlessStopped(reading, stopped);
    if (read === undefined) return failed(mayStart() ? "unknown" : "closed");
    const told = clockOnce([...problems, ...read], clockEffects);
    return told.some(isProblemError)
      ? refused(told)
      : {
          status: "passed",
          draft: { source, descriptor, contract: COMPONENT_CONTRACT },
          warnings: worstProblems(told),
        };
  };

  /** Reads `source` and checks its types, and runs none of it. */
  const readOnly = async (source: string, stopped: AbortSignal): Promise<CheckResult> => {
    const checking = typeCheck.check(source, stopped);
    const read = await readCode(source, stopped);
    if (read.status === "failed") return read;
    const told = read.status === "compiled" ? read.found : read.problems;
    if (isUnread(told)) return { status: "read", problems: told };
    const types = await unlessStopped(checking, stopped);
    if (stopped.aborted) return failed("closed");
    return types === undefined
      ? { status: "read", problems: told, types: "unchecked" }
      : { status: "read", problems: withTypes(told, types, { descriptionRead: false }) };
  };

  /** What the check came to, with what the component's types say once that's known. */
  const addTypes = async (
    result: CheckResult,
    checking: ReturnType<TypeCheck["check"]>,
    stopped: AbortSignal,
  ): Promise<CheckResult> => {
    if (result.status !== "passed" && result.status !== "refused") return result;
    const told = result.status === "passed" ? result.warnings : result.problems;
    if (isUnread(told)) return result;
    const types = await unlessStopped(checking, stopped);
    if (stopped.aborted) return failed("closed");
    if (types === undefined) return { ...result, types: "unchecked" };
    const all = withTypes(told, types, { descriptionRead: true });
    const answer =
      result.status === "passed" ? { ...result, warnings: all } : { ...result, problems: all };
    // A description that works and that TypeScript can't take: most of the code went unchecked.
    return types.inDescription.length > 0 ? { ...answer, types: "unchecked" } : answer;
  };

  return {
    check: async (source, cancelled, types) => {
      const stopped =
        cancelled === undefined ? all.signal : AbortSignal.any([all.signal, cancelled]);
      if (types === "only") return readOnly(source, stopped);
      const checked = inTurn(() => checkNow(source, stopped), {
        signal: stopped,
        answer: () => failed("closed"),
      });
      if (types === undefined) return checked;
      const checking = typeCheck.check(source, stopped);
      return addTypes(await checked, checking, stopped);
    },
    stop: () => {
      const ended = all;
      all = new AbortController();
      ended.abort();
    },
  };
}
