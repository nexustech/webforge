import { COMPONENT_CONTRACT, createRecentlyUsed, sameJson } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { DrawnComponent, DrawResult } from "../../shared/ipc/components.js";
import { createPerMinute } from "../../shared/per-minute.js";
import type { CodeTrust } from "../code-trust.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { createTurns } from "../in-turn.js";
import { log, logFailure } from "../log.js";
import type { ComponentView, DrawOutcome } from "./component-view.js";

/** How long a component has to draw. */
const DRAW_MS = 3_000;

/** How long the view is kept with nothing to draw: at rest it takes about 100 MB. */
const IDLE_MS = 2 * 60_000;

/** The most HTML kept, in characters. */
const KEPT_MAX = 20_000_000;

type Failure = Extract<DrawResult, { status: "failed" }>["reason"];

const failed = (reason: Failure): DrawResult => ({ status: "failed", reason });

/** What a compile without an answer is to who asked: the source's doing, or Webforge's own. */
const COMPILE_FAILURES = {
  timeout: "compile",
  memory: "compile",
  start: "start",
  worker: "unknown",
} as const satisfies Record<
  Extract<
    Awaited<ReturnType<ComponentCompiler["compile"]>>,
    { type: "component-failed" }
  >["reason"],
  Failure
>;

/** What {@link createComponentDrawing} works with. */
export type ComponentDrawingDeps = {
  readonly trust: Pick<CodeTrust, "trusted">;
  readonly compiler: Pick<ComponentCompiler, "compile">;
  /** Makes a view, which starts at once. */
  readonly makeView: () => ComponentView;
  /** Whether a view may start: the editor's window is open, and Webforge isn't quitting. */
  readonly mayStart: () => boolean;
};

/** Draws a site's own components to HTML; see {@link createComponentDrawing}. */
export type ComponentDrawing = {
  /**
   * Draws `component`, of the site `projectId`, with `props`, a placed element's, or gives what it
   * drew with the same before. Never rejects.
   */
  draw(
    projectId: string,
    component: DrawnComponent,
    props: Readonly<Record<string, unknown>>,
  ): Promise<DrawResult>;
  /**
   * Ends the view, every draw asked for so far answered `closed`: the editor's window has gone. What
   * was drawn is kept.
   */
  stop(): void;
  /** As {@link stop}, and forgets what was drawn: the site has closed. */
  forget(): void;
};

/** What's known of one site's drawings, by what each was drawn from. */
const newSite = () => ({
  kept: createRecentlyUsed<string>(KEPT_MAX, (html) => html.length),
  underWay: new Map<string, Promise<DrawResult>>(),
});

/**
 * Draws a site's own components (6.23, ADR 0028), and holds the checks every draw goes through,
 * whoever asks: the canvas (C4), and main's own preview and export (C5) and AI apps' tools (C11).
 *
 * 1. **Trust first.** Only code its owner wrote or confirmed on this computer is compiled or run,
 *    by the SHA-256 of its text, so the source may come with the call: another text isn't trusted.
 * 2. **Nothing the site's file says is believed:** its contract is one this Webforge has, its
 *    descriptor what one may be, and each value one its field may hold.
 * 3. **Nor what the view says:** its HTML is text to clean, never used as anything else here, and
 *    what the component says of itself must be what the site keeps of it.
 *
 * One hidden view draws them all, one at a time. It starts at the first draw, and ends after a
 * while without one, with the editor's window, and with the site. Drawings are kept in memory only.
 */
export function createComponentDrawing(deps: ComponentDrawingDeps): ComponentDrawing {
  const inTurn = createTurns();
  // A view that couldn't start: each ask is answered `start` for a minute, without another try.
  const startFailed = createPerMinute(1, () => performance.now());
  let view: ComponentView | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let site = newSite();

  /** Ends the view alone: a draw still to come starts another. */
  const endView = () => {
    clearTimeout(idle);
    view?.end();
    view = undefined;
  };

  /** Draws in the shared view, started if need be. */
  const drawInView = async (job: Parameters<ComponentView["draw"]>[0]): Promise<DrawOutcome> => {
    if (view === undefined || view.ended() !== undefined) view = deps.makeView();
    return view.draw(job, DRAW_MS);
  };

  /** Why a component has no drawing, from what came of its draw. */
  const failureOf = (outcome: Exclude<DrawOutcome, { status: "drawn" }>): Failure => {
    if (outcome.status === "failed") return outcome.reason;
    if (outcome.end === "start") return "start";
    if (outcome.end === "ended") return "closed";
    return "stopped";
  };

  const drawNew = async (
    { source, descriptor }: DrawnComponent,
    values: Readonly<Record<string, unknown>>,
    key: string,
    asker: typeof site,
  ): Promise<DrawResult> => {
    const compiled = await deps.compiler.compile(source);
    // The compiler stops with the site, whatever it says of a source it had then.
    if (asker !== site) return failed("closed");
    if (compiled.type === "component-refused") return failed("compile");
    if (compiled.type === "component-failed") return failed(COMPILE_FAILURES[compiled.reason]);
    const outcome = await inTurn(async (): Promise<DrawOutcome> => {
      if (asker !== site || !deps.mayStart()) return { status: "lost", end: "ended" };
      if (startFailed.full()) return { status: "lost", end: "start" };
      clearTimeout(idle);
      const drawn = await drawInView({ module: sha256(source), code: compiled.code, values });
      if (drawn.status === "lost" && drawn.end === "start") startFailed.count();
      // Not once the site or the window has gone, which ended the view: nothing's left to stop.
      if (view !== undefined && view.ended() === undefined) idle = setTimeout(endView, IDLE_MS);
      return drawn;
    });
    if (outcome.status !== "drawn") {
      const reason = failureOf(outcome);
      // The reason and no more: never the component's name, nor what it drew (standards §4).
      if (reason !== "closed") {
        log.warn("Webforge could not draw a site's own component", {
          reason: outcome.status === "lost" ? outcome.end : reason,
        });
      }
      return failed(reason);
    }
    // What it says of itself now is what the site keeps of it, or its values were for another.
    if (!sameJson(outcome.descriptor, descriptor)) return failed("definition");
    asker.kept.set(key, outcome.html);
    return { status: "drawn", html: outcome.html };
  };

  return {
    async draw(projectId, component, props) {
      const asker = site;
      const { source, contract, descriptor } = component;
      try {
        if (!(await deps.trust.trusted(projectId))(source)) return { status: "untrusted" };
      } catch (error) {
        logFailure("Webforge could not read which code is trusted", error);
        return failed("unknown");
      }
      if (contract > COMPONENT_CONTRACT) return failed("newer");
      // Loaded at the first draw: main's start-up has no use for the catalogue (#892).
      const { definedDescriptorSchema, drawnValues } = await import(
        "@webforge/site-components/catalogue-data"
      );
      if (!definedDescriptorSchema.safeParse(descriptor).success) return failed("definition");
      const values = drawnValues(descriptor, props);
      const key = sha256(JSON.stringify([source, contract, descriptor, values]));
      const html = asker.kept.get(key);
      if (html !== undefined) return { status: "drawn", html };
      const known = asker.underWay.get(key);
      if (known !== undefined) return known;
      const result = drawNew(component, values, key, asker).finally(() =>
        asker.underWay.delete(key),
      );
      asker.underWay.set(key, result);
      return result;
    },
    // Each is first a new `site`, which every draw asked for already finds is no longer its own. Main
    // still lists a window as its page goes, so `mayStart` alone would let one waiting start a view.
    stop: () => {
      site = { kept: site.kept, underWay: new Map() };
      endView();
    },
    forget: () => {
      site = newSite();
      endView();
    },
  };
}
