import { sameJson } from "@webforge/model";
import type { DrawFailure, DrawnComponent } from "../../shared/ipc/components.js";
import { createPerMinute } from "../../shared/per-minute.js";
import { log, logFailure } from "../log.js";
import type { ComponentView, DrawJob, DrawOutcome, ViewEnd } from "./component-view.js";

/** How long a component has to draw in a view that others have drawn in. */
const SHARED_MS = 3_000;

/** How long it has in a view of its own, where running out of time marks it. */
export const ALONE_MS = 10_000;

/** How long a view is kept with nothing to draw: at rest it takes about 100 MB. */
const IDLE_MS = 2 * 60_000;

/** The most draws one component has in a row, while each change of component starts a view. */
const IN_A_ROW_MAX = 10;

/**
 * What a component is marked for, when its view goes in a draw. Not `main-memory`: main's own work
 * grows it too, a long import of pictures or a day's editing.
 */
const MARKED_IN_A_DRAW: ReadonlySet<ViewEnd> = new Set(["timeout", "crash", "memory", "broken"]);

/**
 * What may have come before the draw, in a view that was already open, and be heard of only now: a
 * crash by the system's doing, or a page that stopped asking after its last answer.
 */
const HEARD_LATE: ReadonlySet<ViewEnd> = new Set(["crash", "broken"]);

/** The time a component is marked at for {@link HEARD_LATE}: main hears of most before a draw. */
const LATE_MAX = 3;

/** With nothing to draw, a crash may be the system's doing, such as one short of memory. */
const MARKED_AT_REST: ReadonlySet<ViewEnd> = new Set(["memory"]);

type Descriptor = DrawnComponent["descriptor"];

/** What it needs of a view, which it only draws in. */
type DrawView = Omit<ComponentView, "read">;

/** What {@link createSharedView} works with. */
export type SharedViewDeps = {
  /** Makes a view, which starts at once. */
  readonly makeView: () => DrawView;
  /** Whether a view may start: the editor's window is open, and Webforge isn't quitting. */
  readonly mayStart: () => boolean;
  /**
   * Called once some of what was drawn no longer {@link SharedAnswer.holds}, as main hears of it, or
   * a component that was failing no longer is.
   */
  readonly onSpoiled: () => void;
};

/** A component to draw, and what it must say of itself. */
export type SharedDraw = DrawJob & {
  readonly descriptor: Descriptor;
  /** Draws it alone in a new view, whatever is known: its mark goes, and a view is tried for. */
  readonly afresh?: boolean;
};

/**
 * What came of a draw: its HTML, or why there's none, and whether it still holds: a view's answers
 * don't once one of its components turns out to have broken it.
 */
export type SharedAnswer = (
  | { readonly status: "drawn"; readonly html: string }
  | { readonly status: "failed"; readonly reason: DrawFailure }
) & { readonly holds: () => boolean };

/** The view a site's own components share; see {@link createSharedView}. */
export type SharedView = {
  /** Draws `draw` when its turn comes. Never rejects. */
  draw(draw: SharedDraw): Promise<SharedAnswer>;
  /** Whether the component whose compiled code is `module` is marked, and so not drawn. */
  marked(module: string): boolean;
  /** Ends the view, every draw asked for so far answered `closed`. Marks stay. */
  stop(): void;
};

/** A view, and the components that have drawn in it. */
type Shared = {
  readonly view: DrawView;
  readonly modules: Set<string>;
  /** It has drawn something, which may turn out wrong. */
  drew: boolean;
  /** One of its answers turned out wrong. */
  doubted: boolean;
};

type Waiting = { readonly draw: SharedDraw; readonly settle: (answer: SharedAnswer) => void };

const never = () => false;

const failed = (reason: DrawFailure): SharedAnswer => ({ status: "failed", reason, holds: never });

/** Why `outcome` is no drawing of a component that says `descriptor` of itself; undefined if it is. */
function faultOf(outcome: DrawOutcome, descriptor: Descriptor): DrawFailure | undefined {
  if (outcome.status === "drawn") {
    // What it says of itself now is what the site keeps of it, or its values were for another.
    return sameJson(outcome.descriptor, descriptor) ? undefined : "definition";
  }
  if (outcome.status === "failed") return outcome.reason;
  if (outcome.end === "start") return "start";
  if (outcome.end === "ended") return "closed";
  return "stopped";
}

/**
 * The one view a site's own components share (6.23, ADR 0028 point 3), whose turn it is in it, and
 * which component is to blame when it breaks.
 *
 * Components in one view share a page, so one can break another's draw. So:
 *
 * - **Only a good drawing is believed from a view that others have drawn in.** Anything else is
 *   tried again, alone, in a new view that takes its place, and that answer counts.
 * - **A component is marked only for what it did alone:** hung, crashed or filled the memory in a
 *   view that has held no other, or broke how its page and main talk. A marked one isn't drawn
 *   again until its source changes, which is another module, its site closes, or a build asks for it
 *   `afresh`. Main's own growth marks nobody.
 * - **When something else broke the view, components stop sharing:** each change of component
 *   starts a view, so the one at fault is caught alone in ordinary use, and nothing waits for a
 *   search. They share again once one is marked, or after a while without a draw.
 * - **What a broken view drew no longer holds,** as any of it may be another component's doing.
 *
 * One draw at a time. Components take turns, and each one's own draws keep their order.
 */
export function createSharedView(deps: SharedViewDeps): SharedView {
  // A view that couldn't start: each ask is answered `start` for a minute, without another try.
  const startFailed = createPerMinute(1, () => performance.now());
  const marks = new Set<string>();
  /** How often each component's view was {@link HEARD_LATE}. */
  const late = new Map<string, number>();
  /** The draws that wait, by component, the one asked for longest ago first. */
  const waiting = new Map<string, Waiting[]>();
  let shared: Shared | undefined;
  let sharing = true;
  let working = false;
  /** Whose turn it was last, and how many it has had in a row. */
  let last = { module: "", turns: 0 };
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** A new one at each {@link SharedView.stop}: what was under way then is no longer wanted. */
  let run = {};

  const mark = (module: string) => {
    marks.add(module);
    sharing = true;
  };

  /** Says that what `view` drew, if anything, no longer holds. */
  const spoil = (view: Shared) => {
    if (view.drew) deps.onSpoiled();
    view.drew = false;
  };

  const endView = () => {
    shared?.view.end();
    shared = undefined;
  };

  /** Takes note of a view that went with nothing to draw. */
  const look = () => {
    const end = shared?.view.ended();
    if (shared === undefined || end === undefined) return;
    const [only, ...others] = shared.modules;
    spoil(shared);
    shared = undefined;
    log.warn("The view that draws a site's own components was ended at rest", { reason: end });
    if (others.length > 0) sharing &&= end === "main-memory";
    else if (only !== undefined && MARKED_AT_REST.has(end)) mark(only);
  };

  /** Draws in `shared` as it is, or in a new view, and says what's wrong with the answer. */
  const drawIn = async ({ descriptor, afresh: _, ...job }: SharedDraw, ms: number) => {
    shared ??= { view: deps.makeView(), modules: new Set(), drew: false, doubted: false };
    const used = shared;
    used.modules.add(job.module);
    const outcome = await used.view.draw(job, ms);
    const fault = faultOf(outcome, descriptor);
    const end = outcome.status === "lost" ? outcome.end : undefined;
    // The reason and no more: never the component's name, nor what it drew (standards §4).
    if (fault !== undefined && fault !== "closed") {
      log.warn("Webforge could not draw a site's own component", {
        reason: end ?? fault,
        alone: used.modules.size === 1,
      });
    }
    if (end !== undefined && shared === used) shared = undefined;
    if (end !== undefined && end !== "ended") spoil(used);
    used.drew ||= fault === undefined;
    const holds = () => {
      const why = used.view.ended();
      return !used.doubted && (why === undefined || why === "ended");
    };
    const answer: SharedAnswer =
      outcome.status === "drawn" && fault === undefined
        ? { status: "drawn", html: outcome.html, holds }
        : // One whose view went is worth another try, whoever asks.
          {
            status: "failed",
            reason: fault ?? "unknown",
            holds: end === undefined ? holds : never,
          };
    return { used, fault, end, answer };
  };

  /** Draws in a view that has held no other component, whose failure is then its own. */
  const drawAlone = async (draw: SharedDraw, mine: typeof run) => {
    const { module } = draw;
    const wasOpen = shared !== undefined;
    let tried = await drawIn(draw, ALONE_MS);
    // Webforge quitting closes a view too, which is nobody's doing.
    const isClosing = () => mine !== run || (tried.end !== undefined && !deps.mayStart());
    if (wasOpen && tried.end !== undefined && HEARD_LATE.has(tried.end) && !isClosing()) {
      const times = (late.get(module) ?? 0) + 1;
      late.set(module, times);
      if (times < LATE_MAX) tried = await drawIn(draw, ALONE_MS);
    }
    if (isClosing()) return { ...tried, answer: failed("closed") };
    if (tried.end === "start") startFailed.count();
    if (tried.end === undefined || !MARKED_IN_A_DRAW.has(tried.end)) return tried;
    mark(module);
    return { ...tried, answer: failed("failing") };
  };

  /** One draw, whose turn it is. */
  const drawNow = async (draw: SharedDraw): Promise<SharedAnswer> => {
    const mine = run;
    look();
    if (!deps.mayStart()) return failed("closed");
    if (draw.afresh) {
      const wasMarked = marks.delete(draw.module);
      endView();
      const { answer } = await drawAlone(draw, mine);
      // Whoever was told it's failing asks again, whatever else came of it.
      if (wasMarked && !marks.has(draw.module) && mine === run) deps.onSpoiled();
      return answer;
    }
    if (marks.has(draw.module)) return failed("failing");
    /** Whether another component has drawn in the view there is now. */
    const isShared = () => [...(shared?.modules ?? [])].some((module) => module !== draw.module);
    if (!sharing && isShared()) endView();
    if (shared === undefined && startFailed.full()) return failed("start");
    if (!isShared()) return (await drawAlone(draw, mine)).answer;

    const first = await drawIn(draw, SHARED_MS);
    if (mine !== run) return failed("closed");
    if (first.fault === undefined) return first.answer;
    endView();
    if (!deps.mayStart()) return failed("closed");
    const second = await drawAlone(draw, mine);
    if (mine !== run) return second.answer;
    // Another answer alone: something else in the first view had broken it.
    first.used.doubted = second.fault !== first.fault;
    if (first.used.doubted) spoil(first.used);
    // Not for main's own growth, which no component is known to have a part in.
    sharing = second.fault !== undefined || first.end === "main-memory";
    return second.answer;
  };

  /**
   * The next draw to do: another component's than the last, if one waits. While they don't share,
   * one draws a few in a row.
   */
  const takeNext = (): Waiting | undefined => {
    const stays = !sharing && last.turns < IN_A_ROW_MAX && waiting.has(last.module);
    const [first, second] = waiting.keys();
    const module = stays ? last.module : first === last.module ? (second ?? first) : first;
    if (module === undefined) return undefined;
    const [next, ...rest] = waiting.get(module) ?? [];
    waiting.delete(module);
    // To the end of the line.
    if (rest.length > 0) waiting.set(module, rest);
    last = { module, turns: module === last.module ? last.turns + 1 : 1 };
    return next;
  };

  const work = async () => {
    working = true;
    clearTimeout(idle);
    for (let next = takeNext(); next !== undefined; next = takeNext()) {
      // One that couldn't even be tried holds up none of the rest.
      const answer = await drawNow(next.draw).catch((error: unknown) => {
        logFailure("Webforge could not try to draw a site's own component", error);
        return failed("unknown");
      });
      next.settle(answer);
    }
    working = false;
    const rest = () => {
      look();
      endView();
      sharing = true;
    };
    // Not once stopped, which left nothing to end.
    if (shared !== undefined || !sharing) idle = setTimeout(rest, IDLE_MS);
  };

  return {
    draw: (draw) =>
      new Promise((settle) => {
        const { module } = draw;
        waiting.set(module, [...(waiting.get(module) ?? []), { draw, settle }]);
        if (!working) void work();
      }),
    marked(module) {
      look();
      return marks.has(module);
    },
    stop() {
      run = {};
      clearTimeout(idle);
      sharing = true;
      // Before the view ends: main still lists a window as its page goes, so `mayStart` alone would
      // let one that waits start another.
      const asked = [...waiting.values()].flat();
      waiting.clear();
      for (const { settle } of asked) settle(failed("closed"));
      endView();
    },
  };
}
