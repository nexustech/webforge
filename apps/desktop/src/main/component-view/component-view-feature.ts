import { readFile } from "node:fs/promises";
import { componentsChannels } from "../../shared/ipc/components.js";
import type { AppFeature } from "../app-feature.js";
import type { AppElectron } from "../app-parts.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { type OpenProject, withProject } from "../with-site.js";
import { type ComponentDrawingDeps, createComponentDrawing } from "./component-drawing.js";
import { createComponentView, type MemoryReading } from "./component-view.js";
import { electronViews } from "./view-window.js";

/** What {@link componentViewFeature} is made with. */
export type ComponentViewFeatureDeps = Pick<
  ComponentDrawingDeps,
  "trust" | "compiler" | "mayStart"
> & {
  readonly electron: Pick<AppElectron, "app" | "BrowserWindow" | "session">;
  readonly session: OpenProject;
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
 * The drawing of a site's own components as a feature (6.23, ADR 0028): its call, for the site open
 * now (R6), and the view's end with the site and with the editor's window, so a view never keeps
 * Webforge open. Nothing starts until the first draw.
 */
export function componentViewFeature(deps: ComponentViewFeatureDeps): AppFeature {
  const { electron, session, reportCrash, pageScript, ...checks } = deps;
  const open = electronViews(electron, (error) =>
    logFailure("Webforge could not load the view that draws a site's own components", error),
  );
  let script: Promise<string> | undefined;
  const drawing = createComponentDrawing({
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
  return {
    register(ipc, isTrustedSender) {
      registerDomain(ipc, isTrustedSender, componentsChannels, {
        draw: withProject(session, drawing.draw),
      });
    },
    site: { closed: drawing.forget },
    page: { gone: drawing.stop },
  };
}
