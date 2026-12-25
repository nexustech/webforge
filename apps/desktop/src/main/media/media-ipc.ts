import { basename, isAbsolute } from "node:path";
import {
  type ChooseProgress,
  MAX_MEDIA_FILES,
  type MediaWanted,
  mediaChannels,
  mediaInternalChannels,
} from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import type { CallsFeature } from "../app-feature.js";
import { registerDomain } from "../ipc.js";
import { createOperations } from "../operations.js";
import type { ProjectSession } from "../project-session.js";
import type { SessionSite } from "../session-site.js";
import { recordUsage } from "../usage/usage.js";
import { staleFailure, withSite } from "../with-site.js";
import { type ImportMediaOptions, importMediaFiles } from "./media-import.js";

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

/** The native dialog of the Media import, injected so the handlers can be tested. */
export type MediaDialogs = {
  /** Asks for the files `wanted` to import; `undefined` if the user cancels. */
  chooseMediaFiles(wanted: MediaWanted): Promise<readonly string[] | undefined>;
};

/** What Media's calls work with (#2003). */
export type MediaCallsDeps = {
  readonly session: Pick<ProjectSession, "staleReason" | "forSession">;
  readonly dialogs: MediaDialogs;
  /** Tells the editor's window how far a `choose` has come (#2748). */
  readonly sendProgress: (operationId: string, progress: ChooseProgress) => void;
};

/**
 * Registers the Media IPC calls (1.16). Dropped files arrive by the paths the preload found for
 * them, or as bytes when they have none; chosen files are read from the paths the native dialog
 * returned. The renderer itself never names a file.
 */
export function mediaCallsFeature(deps: MediaCallsDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { session, dialogs } = deps;
      // The chooser's imports under way, by operation (A14, #2748): a cancel stops its own.
      const operations = createOperations();
      // `media` is registered in two pieces: these calls here, and `prepareThumbnails` with the
      // media feature (media-feature.ts), which keeps the thumbnails' work.
      // Into the site the renderer was loaded for only (R6), checked again as each file is stored.
      registerDomain(
        ipc,
        isTrustedSender,
        {
          import: mediaChannels.import,
          choose: mediaChannels.choose,
          cancelChoose: mediaChannels.cancelChoose,
        },
        {
          import: withSite(
            session,
            (sessionId, files) => counted(importMediaFiles(session.forSession(sessionId), files)),
            (reason) => counted(staleFailure(reason)),
          ),
          // No dialog without the site to import into.
          // Under way from the start, the id with it; one name, one dialog.
          choose: withSite(
            session,
            (sessionId, operationId, wanted) =>
              operations.run(
                operationId,
                (): MediaImportResult => ({ status: "canceled" }),
                async (signal) => {
                  const paths = await dialogs.chooseMediaFiles(wanted);
                  if (paths === undefined || paths.length === 0) {
                    return { status: "canceled" };
                  }
                  // The dialog may have stayed open while a hand-off opened another site: stored
                  // only if not (R6), as each file is stored.
                  return counted(
                    // One wanted, one imported, whatever the dialog gave: a file the caller
                    // wouldn't use is never read, or kept in the site's file (#2752).
                    importFilesAt(
                      session.forSession(sessionId),
                      wanted.files === "one" ? paths.slice(0, 1) : paths,
                      {
                        signal,
                        ...(wanted.kind === "any" ? {} : { kind: wanted.kind }),
                        // Told from 0 at once, so the window can show the files being added, and
                        // stop them.
                        onProgress: (done, total) =>
                          deps.sendProgress(operationId, { done, total }),
                      },
                    ),
                  );
                },
              ),
            staleFailure,
          ),
          cancelChoose: (operationId) => {
            operations.cancel(operationId);
          },
        },
      );
      // Dropped files by the paths the preload found for them (R13b): read in the storage writer,
      // their bytes never cross IPC. Only absolute paths, as the operating system gives them.
      registerDomain(ipc, isTrustedSender, mediaInternalChannels, {
        importPaths: (sessionId, paths) => {
          if (!paths.every((path) => isAbsolute(path))) {
            throw new Error("A dropped file's path must be absolute");
          }
          const reason = session.staleReason(sessionId);
          return counted(
            reason === undefined
              ? importFilesAt(session.forSession(sessionId), paths)
              : { status: "failed", reason },
          );
        },
      });
    },
  };
}

/**
 * Imports the files at `paths` (chosen in the dialog, or copied in the file manager and pasted), at
 * most {@link MAX_MEDIA_FILES}, one at a time: the storage writer reads each, so only one is ever
 * in memory, and none on the main thread (R13b). A folder or a missing file is listed as not taken;
 * the others are still imported.
 */
export function importFilesAt(
  session: Pick<SessionSite, "importFile">,
  paths: readonly string[],
  options?: Pick<ImportMediaOptions, "kind" | "onProgress" | "signal">,
): Promise<MediaImportResult> {
  return importMediaFiles(
    session,
    paths
      .slice(0, MAX_MEDIA_FILES)
      .map((path) => ({ fileName: basename(path).slice(0, 255) || "file", path })),
    options,
  );
}
