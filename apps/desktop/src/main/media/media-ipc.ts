import { isAbsolute } from "node:path";
import {
  type MediaProgress,
  type MediaWanted,
  mediaChannels,
  mediaInternalChannels,
} from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import type { CallsFeature } from "../app-feature.js";
import { registerDomain } from "../ipc.js";
import { createOperations } from "../operations.js";
import type { ProjectSession } from "../project-session.js";
import { recordUsage } from "../usage/usage.js";
import { staleFailure, withSite } from "../with-site.js";
import type { ImportMediaOptions } from "./media-import.js";

/**
 * Counts in the usage summary (5.40) the files an import left out and why, or why it failed: by
 * reason only, never a file's name. Another site opening meanwhile isn't a failure of adding files.
 */
async function counted(
  importing: MediaImportResult | Promise<MediaImportResult>,
): Promise<MediaImportResult> {
  const result = await importing;
  if (result.status === "imported" && result.rejected.length > 0) {
    recordUsage({ kind: "filesFailed", reasons: result.rejected.map((file) => file.reason) });
  } else if (result.status === "failed" && result.reason !== "stale-session") {
    recordUsage({ kind: "filesFailed", reasons: [result.reason] });
  }
  return result;
}

/** What adds files to Media, loaded as the first are added: nothing at start-up needs it (#892). */
export const mediaImporter = () => import("./media-import.js");

/** The native dialog of the Media import, injected so the handlers can be tested. */
export type MediaDialogs = {
  /** Asks for the files `wanted` to import; `undefined` if the user cancels. */
  chooseMediaFiles(wanted: MediaWanted): Promise<readonly string[] | undefined>;
};

/**
 * The imports under way, by operation (A14): files chosen (#2748), dropped or pasted (#2861).
 * Media's Cancel stops any of them, so they are kept together.
 */
export type ImportsUnderWay = {
  /** Runs `work` as import `id`, or answers `refused()` when there's one of that id already. */
  run<T>(
    id: string,
    refused: () => T,
    work: (options: Required<Pick<ImportMediaOptions, "signal" | "onProgress">>) => Promise<T>,
  ): Promise<T>;
  cancel(id: string): void;
};

/** No imports under way yet; `sendProgress` tells the editor's window how far one has come. */
export function createImports(
  sendProgress: (operationId: string, progress: MediaProgress) => void,
): ImportsUnderWay {
  const operations = createOperations();
  return {
    run: (id, refused, work) =>
      operations.run(id, refused, (signal) =>
        // Told from 0 at once, so the window can show the files being added, and stop them.
        work({ signal, onProgress: (done, total) => sendProgress(id, { done, total }) }),
      ),
    cancel: operations.cancel,
  };
}

/** An import asked for by an id already under way: nothing is added. */
const refused = (): MediaImportResult => ({ status: "canceled" });

/** What Media's calls work with (#2003). */
export type MediaCallsDeps = {
  readonly session: Pick<ProjectSession, "staleReason" | "forSession">;
  readonly dialogs: MediaDialogs;
  readonly imports: ImportsUnderWay;
};

/**
 * Registers the Media IPC calls (1.16). Dropped files arrive by the paths the preload found for
 * them, or as bytes when they have none; chosen files are read from the paths the native dialog
 * returned. The renderer itself never names a file.
 */
export function mediaCallsFeature(deps: MediaCallsDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { session, dialogs, imports } = deps;
      // `media` is registered in two pieces: these calls here, and `prepareThumbnails` with the
      // media feature (media-feature.ts), which keeps the thumbnails' work.
      // Into the site the renderer was loaded for only (R6), checked again as each file is stored.
      registerDomain(
        ipc,
        isTrustedSender,
        {
          import: mediaChannels.import,
          choose: mediaChannels.choose,
          cancelImport: mediaChannels.cancelImport,
        },
        {
          import: withSite(
            session,
            (sessionId, operationId, files) =>
              // The window counts a drop itself, as it sends it in several requests.
              imports.run(operationId, refused, async ({ signal }) => {
                const { importMediaFiles } = await mediaImporter();
                return counted(importMediaFiles(session.forSession(sessionId), files, { signal }));
              }),
            (reason) => counted(staleFailure(reason)),
          ),
          // No dialog without the site to import into.
          // Under way from the start, the id with it; one name, one dialog.
          choose: withSite(
            session,
            (sessionId, operationId, wanted) =>
              imports.run(operationId, refused, async (options) => {
                const paths = await dialogs.chooseMediaFiles(wanted);
                if (paths === undefined || paths.length === 0) return refused();
                const { importFilesAt } = await mediaImporter();
                // The dialog may have stayed open while a hand-off opened another site: stored
                // only if not (R6), as each file is stored.
                return counted(
                  // One wanted, one imported, whatever the dialog gave: a file the caller
                  // wouldn't use is never read, or kept in the site's file (#2752).
                  importFilesAt(
                    session.forSession(sessionId),
                    wanted.files === "one" ? paths.slice(0, 1) : paths,
                    { ...options, ...(wanted.kind === "any" ? {} : { kind: wanted.kind }) },
                  ),
                );
              }),
            staleFailure,
          ),
          cancelImport: (operationId) => {
            imports.cancel(operationId);
          },
        },
      );
      // Dropped files by the paths the preload found for them (R13b): read in the storage writer,
      // their bytes never cross IPC. Only absolute paths, as the operating system gives them.
      registerDomain(ipc, isTrustedSender, mediaInternalChannels, {
        importPaths: async (sessionId, operationId, paths) => {
          if (!paths.every((path) => isAbsolute(path))) {
            throw new Error("A dropped file's path must be absolute");
          }
          return imports.run(operationId, refused, async ({ signal }) => {
            const { importFilesAt } = await mediaImporter();
            const reason = session.staleReason(sessionId);
            return counted(
              reason === undefined
                ? importFilesAt(session.forSession(sessionId), paths, { signal })
                : { status: "failed", reason },
            );
          });
        },
      });
    },
  };
}
