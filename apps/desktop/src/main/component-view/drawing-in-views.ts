import { readFile } from "node:fs/promises";
import type { AppElectron } from "../app-parts.js";
import { logFailure } from "../log.js";
import {
  type ComponentDrawing,
  type ComponentDrawingDeps,
  createComponentDrawing,
} from "./component-drawing.js";
import { createComponentView, type MemoryReading } from "./component-view.js";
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
 * The drawing of a site's own components (`component-drawing.ts`) in Electron's hidden windows:
 * all that `component-view-feature.ts` loads at the first draw, and main's start-up doesn't (#892).
 */
export function drawingInViews(deps: DrawingInViewsDeps): ComponentDrawing {
  const { electron, reportCrash, pageScript, ...checks } = deps;
  const open = electronViews(electron, (error) =>
    logFailure("Webforge could not load the view that draws a site's own components", error),
  );
  let script: Promise<string> | undefined;
  return createComponentDrawing({
    ...checks,
    makeView: () =>
      createComponentView({
        open,
        script: () => {
          // One that can't be read now may be for the next view.
          script ??= readFile(pageScript, "utf8").catch((error: unknown) => {
            script = undefined;
            throw error;
          });
          return script;
        },
        memory: (processId) => readMemory(electron.app, processId),
        onStartCrash: reportCrash,
      }),
  });
}
