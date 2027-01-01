import { type ComponentDraft, sameJson } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { DrawFailure, DrawResult } from "../../shared/ipc/components.js";
import type { ComponentCompiler } from "../component-compiler.js";
import type { Turns } from "../in-turn.js";
import { unlessStopped } from "../unless-stopped.js";
import { COMPONENTS_DOING, type ComponentView, type ViewEnd } from "./component-view.js";
import { ALONE_MS } from "./shared-view.js";

/** What {@link createDraftDrawing} works with. */
export type DraftDrawingDeps = {
  readonly compiler: Pick<ComponentCompiler, "compile">;
  /** Makes a view, which starts at once. */
  readonly makeView: () => Pick<ComponentView, "draw" | "end">;
  /** Whether a view may start: the editor's window is open, and Webforge isn't quitting. */
  readonly mayStart: () => boolean;
  /** The check's own turns (`component-check.ts`): with the canvas's, two views at most. */
  readonly inTurn: Turns;
};

/** Draws a component nobody has kept yet; see {@link createDraftDrawing}. */
export type DraftDrawing = {
  /** Draws `draft` with `props`, in its turn, until `cancelled`. Never rejects. */
  draw(
    draft: ComponentDraft,
    props: Readonly<Record<string, unknown>>,
    cancelled: AbortSignal,
  ): Promise<DrawResult>;
  /** Ends every draw asked for so far, answered `closed`. */
  stop(): void;
};

const failed = (reason: DrawFailure): DrawResult => ({ status: "failed", reason });

/** Why there's no drawing once the view has gone. */
function lost(end: ViewEnd): DrawFailure {
  if (end === "start") return "start";
  if (end === "ended") return "closed";
  return COMPONENTS_DOING.some((doing) => doing === end) ? "failing" : "unknown";
}

/**
 * Draws an AI's component for its owner to look at before they keep its code (C12, #2170, ADR 0028
 * point 2). **Whether it may be drawn is settled before it's asked** (`ai-drafts.ts`). It reads and
 * adds to no trust, and keeps nothing of what it drew.
 *
 * Each draw has a hidden view of its own, sealed as every one is, which ends with it. It takes the
 * check's turn, so the two never start a view at once.
 */
export function createDraftDrawing({
  compiler,
  makeView,
  mayStart,
  inTurn,
}: DraftDrawingDeps): DraftDrawing {
  let all = new AbortController();

  const drawNow = async (
    { source, descriptor }: ComponentDraft,
    props: Readonly<Record<string, unknown>>,
    stopped: AbortSignal,
  ): Promise<DrawResult> => {
    const isClosed = () => stopped.aborted || !mayStart();
    if (isClosed()) return failed("closed");
    const compiled = await unlessStopped(compiler.compile(source), stopped);
    if (compiled === undefined || isClosed()) return failed("closed");
    if (compiled.type === "component-refused") return failed("compile");
    if (compiled.type === "component-failed") {
      // It compiled for its check, so this is the computer's doing: worth another try.
      return failed(compiled.reason === "start" ? "start" : "unknown");
    }
    // Loaded at the first draw: main's start-up has no use for the catalogue (#892).
    const { drawnValues } = await import("@webforge/site-components/catalogue-data");
    if (isClosed()) return failed("closed");
    const view = makeView();
    const end = () => view.end();
    stopped.addEventListener("abort", end, { once: true });
    try {
      const drawn = await view.draw(
        { module: sha256(source), code: compiled.code, values: drawnValues(descriptor, props) },
        ALONE_MS,
      );
      if (isClosed()) return failed("closed");
      if (drawn.status === "lost") return failed(lost(drawn.end));
      if (drawn.status === "failed") return failed(drawn.reason);
      // What it says of itself now is what it said to its check.
      return sameJson(drawn.descriptor, descriptor)
        ? { status: "drawn", html: drawn.html }
        : failed("definition");
    } finally {
      stopped.removeEventListener("abort", end);
      if (!stopped.aborted) end();
    }
  };

  return {
    draw: (draft, props, cancelled) => {
      const stopped = AbortSignal.any([all.signal, cancelled]);
      return inTurn(() => drawNow(draft, props, stopped), {
        signal: stopped,
        answer: () => failed("closed"),
      });
    },
    stop: () => {
      const ended = all;
      all = new AbortController();
      ended.abort();
    },
  };
}
