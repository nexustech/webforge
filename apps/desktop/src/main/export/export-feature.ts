import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SiteSnapshot } from "@webforge/model";
import type { Shell } from "electron";
import type { AppFeature } from "../app-feature.js";
import type { DrawForBuild, OwnSources } from "../component-view/site-drawings.js";
import type { SiteFonts } from "../site/site-fonts.js";
import type { WorkerProcess } from "../worker-process.js";
import {
  type CheckPageSizes,
  type ExportDeps,
  exportFeature,
  type RunExport,
  type RunExportOptions,
} from "./export-ipc.js";
import { createExportRunner, type ExportRunner } from "./export-worker-client.js";

/** What the export feature reaches outside itself; fakes in tests. */
export type ExportFeatureDeps = Pick<ExportDeps, "dialogs" | "sendProgress" | "site"> & {
  /** Starts the export worker, a utility process whose crash becomes a local report (R3). */
  readonly startWorker: () => WorkerProcess;
  /** The font files and downloaded families of a theme, read and checked here (2.2). */
  readonly fontsOf: SiteFonts["fontsOf"];
  /** The snapshot an export builds: the one sent, with only the code its owner trusts (#649). */
  readonly snapshotFor: (sent: SiteSnapshot) => Promise<SiteSnapshot>;
  /** What the site's own components draw for it (C5, #2163), from `sources`. */
  readonly drawOwn: DrawForBuild;
  /** Electron's `shell`, whose methods are looked up as they're called (the E2E tests replace them). */
  readonly shell: Pick<Shell, "showItemInFolder" | "openPath">;
  /** Whether a path exists; `existsSync` unless a test says. */
  readonly exists?: (path: string) => boolean;
};

/**
 * Opens an export from disk (3.1): a folder's home page in the browser, a ZIP in the file manager,
 * or `missing` when it was moved or deleted.
 */
export function openExport(
  shell: ExportFeatureDeps["shell"],
  exists: (path: string) => boolean = existsSync,
): ExportDeps["open"] {
  return async ({ destination, format }) => {
    if (format === "zip") {
      if (!exists(destination)) return "missing";
      shell.showItemInFolder(destination);
      return "opened";
    }
    // An error message, rather than a throw, when the folder was moved or deleted.
    const failed = await shell.openPath(join(destination, "index.html"));
    return failed === "" ? "opened" : "missing";
  };
}

/**
 * Shows an export in the file manager (#1171): a folder opened, a ZIP file selected in its folder,
 * or `missing` when it was moved or deleted.
 */
export function showExport(
  shell: ExportFeatureDeps["shell"],
  exists: (path: string) => boolean = existsSync,
): ExportDeps["show"] {
  return async ({ destination, format }) => {
    if (!exists(destination)) return "missing";
    // The report offers this for a folder only (a ZIP has Show ZIP File, `open`), but the channel
    // shows main's last export, whichever it was, not what the renderer thinks it is. A ZIP is
    // selected in its folder: `openPath` would start whatever program opens archives.
    if (format === "zip") {
      shell.showItemInFolder(destination);
      return "opened";
    }
    return (await shell.openPath(destination)) === "" ? "opened" : "missing";
  };
}

/**
 * Export (3.1, A12). Each export runs in a utility process, so building never blocks the window
 * (07): one worker while the site is open, keeping the images it encoded in memory (R15), which
 * goes when the site closes. The worker resolves nothing itself: it gets the site's font files,
 * read and checked here, and asks for each image and document as it reaches it, read from the site
 * the export's handler took as it started (#663). Its runner publishes too (4.5, ADR 0018 §1), in
 * the same worker: the feature gives it for Publish. This is the export's feature in the app's
 * list, and it registers the calls-only `exportFeature` itself, so nothing lists both (#2003).
 */
export function createExportFeature(
  deps: ExportFeatureDeps,
): AppFeature & { readonly runner: ExportRunner } {
  const exports = createExportRunner(deps.startWorker);
  /** The site as it's built, with only the code its owner trusts, and its own components drawn. */
  const toBuild = async (
    sent: SiteSnapshot,
    sources: OwnSources,
    { signal, onProgress }: RunExportOptions,
  ) => {
    const trusted = await deps.snapshotFor(sent);
    const drawn = await deps.drawOwn(trusted, sources, { signal, onProgress });
    if (drawn.status === "cancelled") return { stop: { type: "cancelled" } } as const;
    // Nothing is written (ADR 0028 point 4).
    if (drawn.status === "not-drawn") {
      return { stop: { type: "failed", detail: "component", ...drawn.problem } } as const;
    }
    const snapshot = { ...trusted, drawings: drawn.drawings };
    return { snapshot, ...(await deps.fontsOf(snapshot.theme)) };
  };
  const runExport: RunExport = async (sent, sources, target, options) => {
    const built = await toBuild(sent, sources, options);
    if ("stop" in built) return built.stop;
    return exports.run({ type: "export", ...built, ...target }, options);
  };
  const checkPageSizes: CheckPageSizes = async (sent, sources, options) => {
    const built = await toBuild(sent, sources, options);
    if ("stop" in built) return built.stop;
    return exports.pageSizes({ type: "page-sizes", ...built }, options);
  };
  return {
    runner: exports,
    register: (ipc, isTrustedSender) => {
      exportFeature({
        dialogs: deps.dialogs,
        runExport,
        checkPageSizes,
        sendProgress: deps.sendProgress,
        site: deps.site,
        open: openExport(deps.shell, deps.exists),
        show: showExport(deps.shell, deps.exists),
      }).register(ipc, isTrustedSender);
    },
    // The worker goes, and the images it kept in memory with it (R15).
    site: { closed: () => exports.close() },
  };
}
