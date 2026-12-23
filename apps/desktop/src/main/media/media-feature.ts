import type { Protocol } from "electron";
import { MEDIA_SCHEME, mediaChannels, mediaEvents } from "../../shared/ipc/media.js";
import type { AppFeature } from "../app-feature.js";
import { registerDomain } from "../ipc.js";
import type { ProjectSession } from "../project-session.js";
import { type EventWindow, sendEvent } from "../send-event.js";
import type { WorkerProcess } from "../worker-process.js";
import { createWorkerRequests } from "../worker-requests.js";
import { type MediaDialogs, mediaCallsFeature } from "./media-ipc.js";
import { createMediaResponder } from "./media-protocol.js";

/** What Media is served and imported with (1.16, #985). */
export type MediaFeatureDeps = {
  /** Starts the worker that makes thumbnails, when the first is needed. */
  readonly startWorker: () => WorkerProcess;
  /** The site's openings, which imports go into (R6), and its Media files by hash. */
  readonly session: Pick<ProjectSession, "staleReason" | "forSession" | "readOpenMedia">;
  readonly dialogs: MediaDialogs;
  /** The editor's session's schemes, once Electron is ready. */
  readonly protocol: () => Pick<Protocol, "handle">;
  /**
   * Resolves once no export or publish is running (`ExportRunner.whenIdle`): thumbnails made in
   * the background wait for them (#1682).
   */
  readonly whenFree: () => Promise<void>;
  /** The editor's window, told how far adding chosen files has come (#2748). */
  readonly mainWindow: () => EventWindow | undefined;
};

/**
 * Media (1.16, #985): its images reach the editor through a scheme of its own, as the files the
 * open site keeps, or their WebP thumbnails, made in a long-lived worker started when the first is
 * needed; and its calls import files into the site the renderer was loaded for. Once the canvas
 * has drawn the site, the editor has its thumbnails made in the background (#1682), which stops
 * when the site closes or another opens.
 */
export function mediaFeature(deps: MediaFeatureDeps): AppFeature {
  const requestThumbnail = createWorkerRequests<"thumbnail">(deps.startWorker, 60_000);
  const respond = createMediaResponder({
    readMedia: (hash) => deps.session.readOpenMedia(hash),
    makeThumbnail: async (data, mimeType) => {
      const outcome = await requestThumbnail({ type: "thumbnail", mimeType, data });
      return outcome?.type === "thumbnail" ? outcome.data : undefined;
    },
  });
  let preparing = new AbortController();
  const stopPreparing = () => {
    preparing.abort();
    preparing = new AbortController();
    return preparing.signal;
  };
  return {
    register(ipc, isTrustedSender) {
      deps.protocol().handle(MEDIA_SCHEME, (request) => respond(request.url));
      mediaCallsFeature({
        session: deps.session,
        dialogs: deps.dialogs,
        sendProgress: (operationId, progress) =>
          sendEvent(deps.mainWindow(), mediaEvents.chooseProgress, operationId, progress),
      }).register(ipc, isTrustedSender);
      // For the site the renderer was loaded for only (R6); a window loaded again starts again.
      registerDomain(
        ipc,
        isTrustedSender,
        { prepareThumbnails: mediaChannels.prepareThumbnails },
        {
          prepareThumbnails: (sessionId, hashes) => {
            if (deps.session.staleReason(sessionId) === undefined) {
              const signal = stopPreparing();
              void respond
                .prepare(hashes, { signal, whenFree: deps.whenFree })
                .catch(() => undefined);
            }
          },
        },
      );
    },
    site: {
      opened: () => void stopPreparing(),
      closed: () => void stopPreparing(),
    },
  };
}
