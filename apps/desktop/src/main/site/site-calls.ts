import type { Net } from "electron";
import type { AppFeature, CallsFeature } from "../app-feature.js";
import { bundleNetworkFor, resolveHost } from "../bundle/bundle-download.js";
import { bundleFeature } from "../bundle/bundle-ipc.js";
import { electronBundleFetch } from "../bundle/bundle-net.js";
import type { ElementClipboard } from "../clipboard.js";
import { clipboardFeature } from "../clipboard-ipc.js";
import type { ImportsUnderWay } from "../imports-under-way.js";
import { filePostsParts, postsFeature } from "../posts-ipc.js";
import { type ProjectDeps, type ProjectDialogs, projectFeature } from "../project-ipc.js";
import type { ProjectSession } from "../project-session.js";

/** What the open site's own calls work with (#985). */
export type SiteCallsDeps = {
  readonly session: ProjectSession;
  readonly dialogs: ProjectDialogs;
  /** Damaged sites' recovery, the Recent list, and what runs before another site replaces one. */
  readonly options: Omit<ProjectDeps, "session" | "dialogs">;
  /** Download and bundle (3.9): the only download besides fonts, on the person's click. */
  readonly net: Pick<Net, "request">;
  readonly packaged: boolean;
  readonly clipboard: ElementClipboard;
  /** Puts text on the system clipboard (`clipboard.writeText`). */
  readonly writeText: (text: string) => void;
  /** The imports to Media under way: a paste can be one (#2861). */
  readonly imports: ImportsUnderWay;
  /** *Import Posts…*'s dialog (6.10b). */
  readonly choosePostFiles: () => Promise<readonly string[] | undefined>;
};

/**
 * The open site's calls (#985): opening, saving and closing sites, the Recent list, copying and
 * pasting elements, downloading a file into the site, and importing posts.
 */
export function siteCallsFeature(deps: SiteCallsDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      // Calls only (`CallsFeature`): what this registers is all any of them does.
      const parts: readonly CallsFeature[] = [
        // The site's own session and dialogs: `options` is typed without them.
        projectFeature({ ...deps.options, session: deps.session, dialogs: deps.dialogs }),
        bundleFeature({
          session: deps.session,
          network: bundleNetworkFor(
            { fetch: electronBundleFetch(deps.net), resolve: resolveHost },
            deps.packaged,
          ),
        }),
        clipboardFeature({
          clipboard: deps.clipboard,
          session: deps.session,
          writeText: deps.writeText,
          imports: deps.imports,
        }),
        postsFeature(filePostsParts(deps.choosePostFiles)),
      ];
      for (const part of parts) part.register(ipc, isTrustedSender);
    },
  };
}
