import { trustChannels } from "../shared/ipc/trust.js";
import type { AppFeature } from "./app-feature.js";
import type { CodeTrust } from "./code-trust.js";
import { registerDomain } from "./ipc.js";
import { logFailure } from "./log.js";
import type { ProjectSession } from "./project-session.js";
import { staleFailure, withSite } from "./with-site.js";

/** What code trust works with (#649, #2003). */
export type CodeTrustDeps = {
  readonly trust: Pick<CodeTrust, "trusted" | "trust" | "idle">;
  readonly session: Pick<ProjectSession, "staleReason" | "projectId">;
};

/**
 * Code trust as a feature of the app (#649, A12, #2003): its calls, which of the open site's code
 * its owner trusts, and trusting more of it, only for the site open now (R6), as a renderer
 * loaded for another can't vouch for this one's code; and the record's last write before
 * Webforge exits.
 */
export function codeTrustFeature(deps: CodeTrustDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      const { trust, session } = deps;
      /**
       * A handler that does `work` with the open site's project id, which what's trusted is kept under,
       * once the call's opening is the open site's; a failure saying why otherwise.
       */
      const withProject = <A extends readonly unknown[], R>(
        work: (projectId: string, ...args: A) => R,
      ) =>
        withSite(
          session,
          (_sessionId: string, ...args: A) => {
            const projectId = session.projectId();
            return projectId === undefined ? staleFailure("no-site") : work(projectId, ...args);
          },
          staleFailure,
        );
      registerDomain(ipc, isTrustedSender, trustChannels, {
        untrusted: withProject(async (projectId, texts) => {
          try {
            const trusted = await trust.trusted(projectId);
            const untrusted = texts.flatMap((text, index) => (trusted(text) ? [] : [index]));
            return { status: "checked", untrusted };
          } catch (error) {
            logFailure("Webforge could not read which code is trusted", error);
            return { status: "failed", reason: "unknown" };
          }
        }),
        trust: withProject(async (projectId, texts) => {
          try {
            await trust.trust(projectId, texts);
            return { status: "trusted" };
          } catch (error) {
            logFailure("Webforge could not remember which code is trusted", error);
            return { status: "failed", reason: "unknown" };
          }
        }),
      });
    },
    quit: () => deps.trust.idle(),
  };
}
