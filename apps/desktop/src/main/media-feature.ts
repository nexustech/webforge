import type { Protocol } from "electron";
import {
  type ThumbnailJob,
  type ThumbnailOutcome,
  thumbnailOutcomeSchema,
} from "../shared/export-worker-protocol.js";
import { MEDIA_SCHEME } from "../shared/ipc/media.js";
import type { AppFeature } from "./app-feature.js";
import { registerIpcHandler } from "./ipc.js";
import { type MediaDialogs, registerMediaHandlers } from "./media-ipc.js";
import { createMediaResponder, type MediaResponderOptions } from "./media-protocol.js";
import type { ProjectSession } from "./project-session.js";
import type { WorkerProcess } from "./worker-process.js";
import { createWorkerRequests } from "./worker-requests.js";

/** What Media is served and imported with (1.16, #985). */
export type MediaFeatureDeps = {
  /** Starts the worker that makes thumbnails, when the first is needed. */
  readonly startWorker: () => WorkerProcess;
  /** A Media file of the open site, by hash. */
  readonly readMedia: MediaResponderOptions["readMedia"];
  /** The site's openings, which imports go into (R6). */
  readonly session: Pick<ProjectSession, "staleReason" | "forSession">;
  readonly dialogs: MediaDialogs;
  /** The editor's session's schemes, once Electron is ready. */
  readonly protocol: () => Pick<Protocol, "handle">;
  /**
   * Resolves once no export or publish is running (`ExportRunner.whenIdle`): thumbnails made in
   * the background wait for them (#1682).
   */
  readonly whenFree: () => Promise<void>;
};

/**
 * Media (1.16, #985): its images reach the editor through a scheme of its own, as the files the
 * open site keeps, or their WebP thumbnails, made in a long-lived worker started when the first is
 * needed; and its calls import files into the site the renderer was loaded for. Once the canvas
 * has drawn the site, the editor has its thumbnails made in the background (#1682), which stops
 * when the site closes or another opens.
 */
export function mediaFeature(deps: MediaFeatureDeps): AppFeature {
  const requestThumbnail = createWorkerRequests<ThumbnailOutcome, ThumbnailJob>(
    deps.startWorker,
    thumbnailOutcomeSchema,
    60_000,
  );
  const respond = createMediaResponder({
    readMedia: deps.readMedia,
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
      registerMediaHandlers(ipc, isTrustedSender, deps.session, deps.dialogs);
      // For the site the renderer was loaded for only (R6); a window loaded again starts again.
      registerIpcHandler(ipc, "prepareThumbnails", isTrustedSender, (sessionId, hashes) => {
        if (deps.session.staleReason(sessionId) === undefined) {
          const signal = stopPreparing();
          void respond.prepare(hashes, { signal, whenFree: deps.whenFree }).catch(() => undefined);
        }
        return null;
      });
    },
    site: {
      opened: () => void stopPreparing(),
      closed: () => void stopPreparing(),
    },
  };
}
