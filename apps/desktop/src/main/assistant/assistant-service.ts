import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantStatus,
  type ConversationTurn,
} from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import type { FileCredentialStore } from "../credential-store.js";
import type { JsonStoreFiles } from "../json-store.js";
import { createAssistantHeld } from "./assistant-held.js";
import {
  type AssistantKeys,
  type AssistantKeysOptions,
  createAssistantKeys,
} from "./assistant-keys.js";
import {
  type ConsentReach,
  type EndpointResult,
  isCopilot,
  providersWith,
} from "./assistant-providers.js";
import {
  type AssistantReplies,
  type AssistantRepliesOptions,
  createAssistantReplies,
  type Preflight,
} from "./assistant-replies.js";
import {
  type AssistantFile,
  covers,
  createAssistantSettings,
  givenFor,
  monthOf,
} from "./assistant-settings.js";
import { type CopilotHolder, createCopilotHolder } from "./copilot-holder.js";
import { endpointFor } from "./endpoint.js";
import type { FreshToken } from "./github-tokens.js";
import type { OpenRouterSignIn } from "./openrouter-sign-in.js";

/**
 * The assistant in main (6.9a, ADR 0026), behind the `assistant` domain's calls: its status and
 * the checks before a message, composed from its parts (#2004). The settings, consent and the
 * month's spend are `assistant-settings.ts`'s; the keys, sign-in and model list
 * `assistant-keys.ts`'s; the conversations, replies and drafts `assistant-replies.ts`'s; and the
 * held changes `assistant-held.ts`'s.
 */

/**
 * What the service is built with: in the app, `assistant-feature.ts` gives Electron's. What the
 * replies are built with is documented on `AssistantRepliesOptions`.
 */
export type AssistantServiceOptions = Pick<
  AssistantRepliesOptions,
  | "fetchFn"
  | "projectOf"
  | "emit"
  | "openExternal"
  | "connectTools"
  | "saveVersionBefore"
  | "cancelQuestions"
> & {
  readonly dir: string;
  readonly credentials: FileCredentialStore;
  readonly signIn: OpenRouterSignIn;
  /** GitHub's sign-in (6.37b), documented on `AssistantKeysOptions`. */
  readonly gitHub: AssistantKeysOptions["gitHub"];
  /** Where Copilot's runtime is, for a test's stand-in: its own place, without one. */
  readonly copilotPath?: () => string;
  /** The app's name, for OpenRouter's title header: it carries no content. */
  readonly appName: string;
  readonly now?: () => Date;
  readonly files?: JsonStoreFiles;
};

/**
 * The service and what 6.9b's loop uses beside it: the checks before sending, the endpoint, and
 * adding a reply's cost.
 */
export type Assistant = AssistantService &
  Pick<AssistantReplies, "endAll"> &
  Pick<AssistantKeys, "endGitHubSignIn" | "freshGitHubToken" | "gitHubTokenRefused"> & {
    /** Copilot's runtime (6.37c): its left folders swept once the window is open, and its stop. */
    readonly copilot: Pick<CopilotHolder, "sweep" | "stop">;
    /** Each site's conversation, by its project id, in memory only (§6): the replies keep it. */
    readonly conversations: Map<string, ConversationTurn[]>;
    /**
     * Whether anything of `session`'s site may be sent now: it's the open site, the app's and the
     * site's yes are given (§4), the person is signed in, a model is chosen, and the month's limit
     * isn't reached (§5). `send` and `draft` both ask it first.
     */
    preflight(session: string): Promise<Preflight>;
    /** Where model calls go now, with the key and the model (§2). */
    endpoint(): Promise<EndpointResult>;
    /** Adds a reply's cost to the month's (§5), saying so at 80% and at the limit. */
    addCost(usd: number): Promise<AssistantStatus["month"]>;
  };

/** Whether `file`'s yes is to the present wording, and for where requests go: `reach`. */
const consentedTo = (file: AssistantFile, reach: ConsentReach) =>
  file.consentVersion === ASSISTANT_CONSENT_VERSION && covers(file.consentReach, reach);

/** The assistant's service in main (see the top of this file). */
export function createAssistantService(options: AssistantServiceOptions): Assistant {
  const copilot = createCopilotHolder({
    userData: options.dir,
    ...(options.copilotPath === undefined ? {} : { path: options.copilotPath }),
    token: copilotToken,
    refused: async (token, failure) =>
      (await gitHubConsented()) ? keys.gitHubTokenRefused(token, failure) : "consent-needed",
  });
  const providerOf = providersWith(options.gitHub.offered ? copilot.models : undefined);
  const settings = createAssistantSettings({
    dir: options.dir,
    now: options.now ?? (() => new Date()),
    ...(options.files === undefined ? {} : { files: options.files }),
    // Each part asks another only once all are built: never while one is being built.
    keys: {
      listed: () => keys.listed(),
      turn: (work) => keys.turn(work),
      forgetKeysOf: (from, to) => keys.forgetKeysOf(from, to),
      leaving: (to) => {
        keys.leaving(to);
        copilot.chosen(isCopilot(to));
      },
      // Its sign-in goes, so the runtime stops at once: not waited for, as this has the keys' turn.
      forgetAll: () => keys.forgetAll().finally(() => void copilot.stop()),
    },
    providerOf,
    projectOf: options.projectOf,
    emit: options.emit,
    changed,
  });
  const keys = createAssistantKeys({
    credentials: options.credentials,
    signIn: options.signIn,
    gitHub: options.gitHub,
    fetchFn: options.fetchFn,
    settings,
    providerOf,
    changed,
  });
  const { read } = settings;
  const held = createAssistantHeld({
    projectOf: options.projectOf,
    emit: options.emit,
    connectTools: options.connectTools,
    replies: {
      replyingIn: (project) => replies.replyingIn(project),
      turnOf: (project, replyId) => replies.turnOf(project, replyId),
      settled: (project, replyId, steps) => replies.settled(project, replyId, steps),
      safetyFirst: (session, project, turn) => replies.safetyFirst(session, project, turn),
    },
  });
  const replies = createAssistantReplies({
    fetchFn: options.fetchFn,
    projectOf: options.projectOf,
    emit: options.emit,
    openExternal: options.openExternal,
    connectTools: options.connectTools,
    saveVersionBefore: options.saveVersionBefore,
    cancelQuestions: options.cancelQuestions,
    preflight,
    endpoint,
    settings,
    held,
    changed,
  });

  /** The status, with the provider it's of and whether its key is kept. */
  const look = async () => {
    const file = await read();
    const chosen = providerOf(file.provider);
    const hasKey = chosen.key !== null && (await options.credentials.get(chosen.key.name)) !== null;
    const now = chosen.reach;
    const status: AssistantStatus = {
      enabled: consentedTo(file, now),
      consentVersion: file.consentVersion,
      consentReach: givenFor(file.consentReach),
      provider: chosen.status(hasKey),
      reach: now.reach,
      model: file.model,
      month: monthOf(file),
      reviewBeforeApplying: file.reviewBeforeApplying,
      allowRetainingModels: file.allowRetainingModels,
    };
    return { status, chosen, hasKey };
  };
  const status = async (): Promise<AssistantStatus> => (await look()).status;

  /** Whether the consent covers GitHub, whichever provider is chosen now. */
  async function gitHubConsented(): Promise<boolean> {
    return consentedTo(await read(), providerOf({ kind: "copilot" }).reach);
  }

  /**
   * The token Copilot's code uses, for a model list, a reply, a draft and the runtime's own ask
   * part way through: only while the consent covers GitHub, read before it's asked for and again
   * after, as a turn-off may have come while GitHub answered and the store not let the pair go.
   */
  async function copilotToken(): Promise<FreshToken | { readonly status: "consent-needed" }> {
    if (!(await gitHubConsented())) return { status: "consent-needed" };
    const fresh = await keys.freshGitHubToken();
    return (await gitHubConsented()) ? fresh : { status: "consent-needed" };
  }

  /** The status, told to the window too: Settings and the panel follow it. */
  async function changed(): Promise<AssistantStatus> {
    const next = await status();
    options.emit({ type: "status", status: next });
    return next;
  }

  async function preflight(session: string): Promise<Preflight> {
    const { status: current, chosen, hasKey } = await look();
    const project = options.projectOf(session);
    if (project === undefined) return { status: "no-site" };
    if (!current.enabled) return { status: "consent-needed" };
    if (current.reach !== "this-computer" && !(await settings.siteConsent(session)).allowed) {
      return { status: "consent-needed" };
    }
    // A provider one signs in to (OpenRouter), not signed in.
    if (chosen.key?.required === true && !hasKey) {
      return { status: "not-signed-in" };
    }
    if (current.model === null) return { status: "no-model" };
    if (current.month.reached) return { status: "limit-reached" };
    return { status: "ok", project };
  }
  async function endpoint(): Promise<EndpointResult> {
    const file = await read();
    const found = await endpointFor(providerOf, file, options.credentials, options.appName);
    // The model's prices, for a cut call's estimate (#2670): as last listed, else as kept with it,
    // so a model chosen before they were kept has them once its list is read again.
    const pricesUsd =
      keys.listed().find((each) => each.id === file.model?.id)?.pricesUsd ?? file.model?.pricesUsd;
    return found.status === "ok" && pricesUsd !== undefined
      ? { ...found, endpoint: { ...found.endpoint, pricesUsd } }
      : found;
  }

  return {
    conversations: replies.conversations,
    status,
    setEnabled: settings.setEnabled,
    update: settings.update,
    signIn: keys.signIn,
    finishSignIn: keys.finishSignIn,
    cancelSignIn: keys.cancelSignIn,
    gitHubCode: keys.gitHubCode,
    gitHubSignedIn: keys.gitHubSignedIn,
    gitHubSignOut: async () => {
      const ended = await keys.gitHubSignOut();
      if (ended.status !== "not-offered") void copilot.stop();
      return ended;
    },
    endGitHubSignIn: keys.endGitHubSignIn,
    freshGitHubToken: keys.freshGitHubToken,
    gitHubTokenRefused: keys.gitHubTokenRefused,
    copilot,
    setKey: keys.setKey,
    models: keys.models,
    siteConsent: settings.siteConsent,
    setSiteConsent: settings.setSiteConsent,
    preflight,
    endpoint,
    send: replies.send,
    draft: replies.draft,
    cancelDraft: replies.cancelDraft,
    stop: replies.stop,
    endAll: replies.endAll,
    applyHeld: held.applyHeld,
    discardHeld: held.discardHeld,
    newConversation: replies.newConversation,
    conversation: replies.conversation,
    answer: replies.answer,
    openLink: replies.openLink,
    addCost: settings.addCost,
  };
}
