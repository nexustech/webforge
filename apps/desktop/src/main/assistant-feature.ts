import { t } from "@webforge/i18n/main";
import type { Net, Shell } from "electron";
import { ASSISTANT_APP_ID } from "../shared/ipc/ai.js";
import { type AssistantEvent, assistantEvents } from "../shared/ipc/assistant.js";
import { localDay } from "../shared/local-day.js";
import type { AiAppsFeature } from "./ai-apps/ai-apps-feature.js";
import type { AppFeature } from "./app-feature.js";
import { COPILOT_OFFERED } from "./assistant/assistant-providers.js";
import {
  type Assistant,
  type AssistantServiceOptions,
  createAssistantService,
} from "./assistant/assistant-service.js";
import { createOpenRouterSignIn } from "./assistant/openrouter-sign-in.js";
import { assistantCallsFeature } from "./assistant-ipc.js";
import type { ProjectSession } from "./project-session.js";
import { type EventWindow, sendEvent } from "./send-event.js";
import type { Versions } from "./versions-ipc.js";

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

/**
 * The assistant (6.9a, ADR 0026, #985): its calls, registered once Electron is ready. Its model
 * calls and sign-in go through `net.fetch`, for the system's proxy.
 */
export function assistantFeature(deps: AssistantFeatureDeps): AppFeature {
  const fetchFn: typeof fetch = (input, init) => deps.electron().net.fetch(input as string, init);
  const openExternal = (url: string) => deps.electron().shell.openExternal(url);
  /** Made once Electron is ready: until then, nothing is under way to end. */
  let service: Assistant | undefined;
  /** Whatever is under way ends: no Cancel or Stop will come from a page that's gone (#2671). */
  const endAll = () => service?.endAll();
  /** The page showing GitHub's code goes with the window's page: no site's, so no site ends it. */
  const pageGone = () => {
    endAll();
    service?.endGitHubSignIn();
  };
  return {
    // The folders a crash left of Copilot's runtime (6.37c).
    started: () => void service?.copilot.sweep(),
    // The runtime itself: told to stop first, and waited for once the site has closed, so a slow
    // one holds nothing else up.
    closing: async () => void service?.copilot.stop(),
    quit: async () => service?.copilot.stop(),
    // A site closed, or another opened over it: its drafts and replies end with it.
    site: { closed: endAll },
    // The window's page going (a reload, a hand-off's, the window closed): its own end (#2682).
    page: { loading: pageGone, gone: pageGone },
    register(ipc, isTrustedSender) {
      const made = createAssistantService({
        dir: deps.userData,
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
      service = made;
      assistantCallsFeature({ service: made }).register(ipc, isTrustedSender);
    },
  };
}
