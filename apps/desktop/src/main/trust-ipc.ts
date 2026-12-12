import type { IpcMain } from "electron";
import { trustChannels } from "../shared/ipc/trust.js";
import type { AppFeature } from "./app-feature.js";
import type { CodeTrust } from "./code-trust.js";
import { registerDomain } from "./ipc.js";
import { logFailure } from "./log.js";
import type { ProjectSession } from "./project-session.js";
import { staleFailure, withSite } from "./with-site.js";

/**
 * Registers the `trust` IPC calls (#649): which of the open site's code its owner trusts, and
 * trusting more of it. Only for the site open now (R6): a renderer loaded for another can't
 * vouch for this one's code.
 */
export function registerTrustHandlers(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  trust: Pick<CodeTrust, "trusted" | "trust">,
  session: Pick<ProjectSession, "staleReason" | "projectId">,
): void {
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
}

/**
 * Code trust as a feature of the app (#649, A12): its IPC calls, and the record's last write
 * before Webforge exits.
 */
export function codeTrustFeature(
  trust: Pick<CodeTrust, "trusted" | "trust" | "idle">,
  session: Pick<ProjectSession, "staleReason" | "projectId">,
): AppFeature {
  return {
    register: (ipc, isTrustedSender) => {
      registerTrustHandlers(ipc, isTrustedSender, trust, session);
    },
    quit: () => trust.idle(),
  };
}
