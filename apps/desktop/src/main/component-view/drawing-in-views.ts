import { readFile } from "node:fs/promises";
import { onceUntilFailure } from "@webforge/pipeline/light";
import type { AppElectron } from "../app-parts.js";
import { createTurns } from "../in-turn.js";
import { logFailure } from "../log.js";
import {
  type ComponentCheck,
  type ComponentCheckDeps,
  createComponentCheck,
} from "./component-check.js";
import {
  type ComponentDrawing,
  type ComponentDrawingDeps,
  createComponentDrawing,
} from "./component-drawing.js";
import { createComponentView, type MemoryReading } from "./component-view.js";
import { createDraftDrawing, type DraftDrawing } from "./draft-drawing.js";
import { createTypeCheck, type TypeCheck } from "./type-check.js";
import { electronViews } from "./view-window.js";

/** What {@link drawingInViews} is made with. */
export type DrawingInViewsDeps = Pick<
  ComponentDrawingDeps,
  "trust" | "compiler" | "mayStart" | "onSpoiled"
> & {
  readonly electron: Pick<AppElectron, "app" | "BrowserWindow" | "session">;
  /** The view's page script, as it's built. */
  readonly pageScript: string;
  /** Writes a crash report: a view's process went before any component's code ran in it. */
  readonly reportCrash: (exitCode: number) => void;
  /** Reads what a component drew for its check (`component-check.ts`). */
  readonly checkTried: ComponentCheckDeps["checkTried"];
  /** Starts the process that checks types, and hears of it going while it had nothing to do (#2167). */
  readonly typeCheckProcess: {
    readonly start: Parameters<typeof createTypeCheck>[0];
    readonly onCrash: Parameters<typeof createTypeCheck>[1];
  };
};

/**
 * The memory of the process `processId` and of main, now. On Windows it's what a process has for
 * itself when that is more: a busy computer takes back part of what it has in use.
 */
function readMemory(
  app: Pick<AppElectron["app"], "getAppMetrics">,
  processId: number | undefined,
): MemoryReading {
  const metrics = app.getAppMetrics();
  const bytes = (metric: (typeof metrics)[number] | undefined) =>
    metric === undefined
      ? undefined
      : Math.max(metric.memory.workingSetSize, metric.memory.privateBytes ?? 0) * 1024;
  return {
    view: processId === undefined ? undefined : bytes(metrics.find((m) => m.pid === processId)),
    main: bytes(metrics.find((m) => m.type === "Browser")),
  };
}

/**
 * The drawing of a site's own components (`component-drawing.ts`), the check of one before it's
 * added (`component-check.ts`) and the drawing of an AI's for its owner to look at
 * (`draft-drawing.ts`), in Electron's hidden windows: one for the first, and one for the other two:
 * all that `component-view-feature.ts` loads at the first draw, and main's start-up doesn't (#892).
 */
export function drawingInViews(deps: DrawingInViewsDeps): {
  readonly drawing: ComponentDrawing;
  readonly check: ComponentCheck;
  readonly drafts: DraftDrawing;
  readonly typeCheck: TypeCheck;
} {
  const { electron, reportCrash, pageScript, checkTried, typeCheckProcess, ...checks } = deps;
  const open = electronViews(electron, (error) =>
    logFailure("Webforge could not load the view that draws a site's own components", error),
  );
  // One that can't be read now may be for the next view.
  const script = onceUntilFailure(() => readFile(pageScript, "utf8"));
  const makeView = () =>
    createComponentView({
      open,
      script,
      memory: (processId) => readMemory(electron.app, processId),
      onStartCrash: reportCrash,
    });
  const { compiler, mayStart } = checks;
  const inTurn = createTurns();
  const typeCheck = createTypeCheck(typeCheckProcess.start, typeCheckProcess.onCrash);
  return {
    drawing: createComponentDrawing({ ...checks, makeView }),
    // Never given the trust: passing is none.
    check: createComponentCheck({ compiler, mayStart, makeView, checkTried, inTurn, typeCheck }),
    // Nor this: what it draws is trusted by nobody.
    drafts: createDraftDrawing({ compiler, mayStart, makeView, inTurn }),
    typeCheck,
  };
}
