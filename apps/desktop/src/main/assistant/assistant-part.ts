import { t } from "@webforge/i18n/main";
import type { Net, Shell } from "electron";
import { ASSISTANT_APP_ID } from "../../shared/ipc/ai.js";
import { type AssistantEvent, assistantEvents } from "../../shared/ipc/assistant.js";
import { localDay } from "../../shared/local-day.js";
import type { AiAppsFeature } from "../ai-apps/ai-apps-feature.js";
import { type AssistantService, assistantCalls } from "../assistant-ipc.js";
import type { ProjectSession } from "../project-session.js";
import { type EventWindow, sendEvent } from "../send-event.js";
import type { Versions } from "../versions-ipc.js";
import { COPILOT_OFFERED } from "./assistant-providers.js";
import {
  type Assistant,
  type AssistantServiceOptions,
  createAssistantService,
} from "./assistant-service.js";
import { createOpenRouterSignIn } from "./openrouter-sign-in.js";

/** What the assistant works with (6.9a, ADR 0026, #985). */
export type AssistantFeatureDeps = {
  /** The person's own data folder, where its settings are kept. */
  readonly userData: string;
  /** The keychain's store, for the assistant's provider keys only (ADR 0026). */
  readonly credentials: AssistantServiceOptions["credentials"];
  /** Looked up as each is called: the E2E tests stand in for the model and the browser. */
  readonly electron: () => {
    readonly net: Pick<Net, "fetch">;
    readonly shell: Pick<Shell, "openExternal">;
  };
  /** The editor's window, told of the conversation as it goes. */
  readonly window: () => EventWindow | undefined;
  readonly site: Pick<ProjectSession, "staleReason" | "projectId">;
  /** The tools it works with: AI apps', in memory, with *AI apps* on or off (6.9b). */
  readonly tools: Pick<AiAppsFeature, "connectAssistant" | "cancel">;
  readonly versions: Pick<Versions, "saveVersionBefore">;
};

/** The assistant as `assistantFeature` holds it once it's loaded: its calls, and what ends them. */
export type AssistantPart = Pick<Assistant, "endAll" | "endGitHubSignIn" | "copilotTokens"> & {
  readonly calls: AssistantService;
};

/**
 * The assistant's service with Electron's parts, loaded at the first call (`assistantFeature`,
 * #2884). Its model calls and sign-in go through `net.fetch`, for the system's proxy.
 */
export function assistantPart(
  deps: AssistantFeatureDeps,
  copilot: AssistantServiceOptions["copilot"],
): AssistantPart {
  const fetchFn: typeof fetch = (input, init) => deps.electron().net.fetch(input as string, init);
  const openExternal = (url: string) => deps.electron().shell.openExternal(url);
  const service = createAssistantService({
    dir: deps.userData,
    copilot,
    credentials: deps.credentials,
    fetchFn,
    appName: t("app.name"),
    signIn: createOpenRouterSignIn({
      fetchFn,
      openExternal,
      // The person's own day, as the rest of the app dates things (#2783).
      keyLabel: () => t("assistant.signIn.keyLabel", { date: localDay() }),
      donePage: () => ({
        title: t("assistant.signIn.donePageTitle"),
        body: t("assistant.signIn.donePage"),
      }),
    }),
    gitHub: {
      offered: COPILOT_OFFERED,
      clientId: import.meta.env.MAIN_VITE_GITHUB_CLIENT_ID,
    },
    projectOf: (session) =>
      deps.site.staleReason(session) === undefined ? deps.site.projectId() : undefined,
    emit: (event: AssistantEvent) => sendEvent(deps.window(), assistantEvents.event, event),
    openExternal,
    connectTools: (beforeCommand, stage) => deps.tools.connectAssistant(beforeCommand, stage),
    cancelQuestions: () => deps.tools.cancel(ASSISTANT_APP_ID),
    // The conversation's safety version (S20): its id, for Version History's button.
    saveVersionBefore: async (session, name) => {
      const saved = await deps.versions.saveVersionBefore(session, name);
      if (saved.status === "saved") return { status: "saved", versionId: saved.version.id };
      return saved.status === "skipped" ? { status: "held" } : { status: "failed" };
    },
  });
  return {
    calls: assistantCalls(service),
    endAll: service.endAll,
    endGitHubSignIn: service.endGitHubSignIn,
    copilotTokens: service.copilotTokens,
  };
}
