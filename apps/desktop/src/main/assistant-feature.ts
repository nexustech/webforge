import { t } from "@webforge/i18n/main";
import type { Net, Shell } from "electron";
import { ASSISTANT_APP_ID } from "../shared/ipc/ai.js";
import { type AssistantEvent, assistantEvents } from "../shared/ipc/assistant.js";
import type { AiAppsFeature } from "./ai-apps/ai-apps-feature.js";
import type { AppFeature } from "./app-feature.js";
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
import { type PageWindow, pageWatcher } from "./window-pages.js";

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
  /**
   * The editor's window, told of the conversation as it goes, and watched: as its page goes, the
   * drafts and replies end (#2671).
   */
  readonly window: () => (EventWindow & PageWindow) | undefined;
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
  const watch = pageWatcher({ loading: endAll, gone: endAll });
  return {
    // A site closed, or another opened over it: its drafts and replies end with it.
    site: { closed: endAll },
    register(ipc, isTrustedSender) {
      const made = createAssistantService({
        dir: deps.userData,
        credentials: deps.credentials,
        fetchFn,
        appName: t("app.name"),
        signIn: createOpenRouterSignIn({
          fetchFn,
          openExternal,
          keyLabel: () =>
            t("assistant.signIn.keyLabel", { date: new Date().toISOString().slice(0, 10) }),
          donePage: () => ({
            title: t("assistant.signIn.donePageTitle"),
            body: t("assistant.signIn.donePage"),
          }),
        }),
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
      assistantCallsFeature({
        service: {
          ...made,
          // The window that asks for a draft or a reply is watched from then on, not from its first
          // load: its page going ends them (#2671).
          send: (...args) => {
            watch(deps.window());
            return made.send(...args);
          },
          draft: (...args) => {
            watch(deps.window());
            return made.draft(...args);
          },
        },
      }).register(ipc, isTrustedSender);
    },
  };
}
