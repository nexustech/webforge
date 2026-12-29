import { type ClipboardReadResult, clipboardChannels } from "../shared/ipc/clipboard.js";
import type { CallsFeature } from "./app-feature.js";
import type { ElementClipboard } from "./clipboard.js";
import type { ImportsUnderWay } from "./imports-under-way.js";
import { registerDomain } from "./ipc.js";
import { counted, mediaImporter } from "./media/media-ipc.js";
import type { ProjectSession } from "./project-session.js";
import { staleFailure, withSite } from "./with-site.js";

/** What copying and pasting elements works with (1.25). */
export type ClipboardDeps = {
  readonly clipboard: ElementClipboard;
  readonly session: Pick<ProjectSession, "staleReason" | "forSession">;
  /** Puts text on the system clipboard (`clipboard.writeText`). */
  readonly writeText: (text: string) => void;
  /** The imports under way, which Media's Cancel stops (#2861). */
  readonly imports: ImportsUnderWay;
};

/**
 * The clipboard's calls as a feature (1.25, #2003): copying and pasting elements, only from a
 * renderer loaded for the site open now (R6), as pasting can store images in it.
 */
export function clipboardFeature(deps: ClipboardDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { clipboard, session, writeText, imports } = deps;
      registerDomain(ipc, isTrustedSender, clipboardChannels, {
        write: withSite(
          session,
          (sessionId, elements) => clipboard.write(session.forSession(sessionId), elements),
          staleFailure,
        ),
        read: withSite(
          session,
          (sessionId, operationId) =>
            imports.run(
              operationId,
              (): ClipboardReadResult => ({ status: "empty" }),
              (options) => {
                // Reading the clipboard waits: what it stores, it stores only if the site is still
                // open.
                const site = session.forSession(sessionId);
                return clipboard.read(site, {
                  files: async (paths) =>
                    counted((await mediaImporter()).importFilesAt(site, paths, options)),
                  image: async (file) =>
                    counted((await mediaImporter()).importMediaFiles(site, [file], options)),
                });
              },
            ),
          staleFailure,
        ),
        copyText: (text) => {
          writeText(text);
        },
      });
    },
  };
}
