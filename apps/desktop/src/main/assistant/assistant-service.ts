import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantEvent,
  type AssistantStatus,
  type ConversationTurn,
} from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import type { CredentialStore } from "../credential-store.js";
import type { JsonStoreFiles } from "../json-store.js";
import { createAssistantHeld } from "./assistant-held.js";
import { createAssistantKeys } from "./assistant-keys.js";
import type { ToolClient } from "./assistant-loop.js";
import { type EndpointResult, providerOf } from "./assistant-providers.js";
import { createAssistantReplies, type Preflight, type SafetySave } from "./assistant-replies.js";
import { covers, createAssistantSettings, monthOf } from "./assistant-settings.js";
import { endpointFor } from "./endpoint.js";
import type { OpenRouterSignIn } from "./openrouter-sign-in.js";

/**
 * The assistant in main (6.9a, ADR 0026), behind the `assistant` domain's calls: its status and
 * the checks before a message, composed from its parts (#2004). The settings, consent and the
 * month's spend are `assistant-settings.ts`'s; the keys, sign-in and model list
 * `assistant-keys.ts`'s; the conversations, replies and drafts `assistant-replies.ts`'s; and the
 * held changes `assistant-held.ts`'s.
 */

/** What the service is built with: in the app, `assistant-feature.ts` gives Electron's. */
export type AssistantServiceOptions = {
  readonly dir: string;
  readonly credentials: CredentialStore;
  readonly signIn: OpenRouterSignIn;
  /** Electron's `net.fetch`, for the system's proxy. */
  readonly fetchFn: typeof fetch;
  /** The app's name, for OpenRouter's title header: it carries no content. */
  readonly appName: string;
  /** The open site's project id for a session, or undefined if it isn't the open one. */
  readonly projectOf: (session: string) => string | undefined;
  /** Sends an event to the editor window. */
  readonly emit: (event: AssistantEvent) => void;
  /** Opens a web address in the person's browser (`shell.openExternal`). */
  readonly openExternal: (url: string) => Promise<void>;
  /**
   * Connects to 4.9's tool layer for a reply (6.9b): the MCP service's in-memory client, with
   * `beforeCommand` run ahead of each of its commands.
   */
  readonly connectTools: (
    beforeCommand: () => Promise<void>,
    /** The reply whose changes are held (6.9e): its requests go to its draft in the window. */
    stage?: string,
  ) => Promise<{ readonly client: ToolClient; close(): Promise<void> }>;
  /**
   * Saves a version of `session`'s site named `name` before the assistant's first change (S20):
   * `saved` with its id; `held` when one from the last few minutes holds the site from before
   * already; `failed` when none could be saved.
   */
  readonly saveVersionBefore: (session: string, name: string) => Promise<SafetySave>;
  /**
   * Closes any question the window is asking for the assistant's commands (D7), unanswered: Stop
   * doesn't wait for the person's answer (6.9b), and isn't their no (5.34).
   */
  readonly cancelQuestions: () => void;
  readonly now?: () => Date;
  readonly files?: JsonStoreFiles;
};

/**
 * The service and what 6.9b's loop uses beside it: the checks before sending, the endpoint, and
 * adding a reply's cost.
 */
export type Assistant = AssistantService & {
  /** Each site's conversation, by its project id, in memory only: 6.9b's loop adds the turns. */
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

/** The assistant's service in main (see the top of this file). */

/** The assistant's service in main (see the top of this file). */
export function createAssistantService(options: AssistantServiceOptions): Assistant {
  const settings = createAssistantSettings({
    dir: options.dir,
    now: options.now ?? (() => new Date()),
    ...(options.files === undefined ? {} : { files: options.files }),
    // Each part asks another only once all are built: never while one is being built.
    keys: {
      listed: () => keys.listed(),
      leaving: (from) => keys.leaving(from),
      forgetAll: () => keys.forgetAll(),
    },
    projectOf: options.projectOf,
    emit: options.emit,
    changed,
  });
  const keys = createAssistantKeys({
    credentials: options.credentials,
    signIn: options.signIn,
    fetchFn: options.fetchFn,
    settings,
    changed,
  });
  const { read } = settings;
  const held = createAssistantHeld({
    projectOf: options.projectOf,
    emit: options.emit,
    connectTools: (beforeCommand) => options.connectTools(beforeCommand),
    replies: {
      replyingIn: (project) => replies.replyingIn(project),
      turnOf: (project, replyId) => replies.turnOf(project, replyId),
      settled: (project, replyId) => replies.settled(project, replyId),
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
    preflight: (session) => preflight(session),
    endpoint,
    settings,
    held,
  });

  /** The status, with the provider it's of and whether its key is kept. */
  const look = async () => {
    const file = await read();
    const chosen = providerOf(file.provider);
    const hasKey = chosen.key !== null && (await options.credentials.get(chosen.key.name)) !== null;
    const now = chosen.reach;
    const status: AssistantStatus = {
      enabled: file.consentVersion === ASSISTANT_CONSENT_VERSION && covers(file.consentReach, now),
      consentVersion: file.consentVersion,
      consentReach: file.consentReach,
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

  /** The status, told to the window too: Settings and the panel follow it. */
  async function changed(): Promise<AssistantStatus> {
    const next = await status();
    options.emit({ type: "status", status: next });
    return next;
  }

  const preflight = async (session: string): Promise<Preflight> => {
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
  };
  async function endpoint(): Promise<EndpointResult> {
    return endpointFor(await read(), options.credentials, options.appName);
  }

  return {
    conversations: replies.conversations,
    status,
    setEnabled: settings.setEnabled,
    update: settings.update,
    signIn: keys.signIn,
    finishSignIn: keys.finishSignIn,
    cancelSignIn: keys.cancelSignIn,
    setKey: keys.setKey,
    models: keys.models,
    siteConsent: settings.siteConsent,
    setSiteConsent: settings.setSiteConsent,
    preflight,
    endpoint,
    send: replies.send,
    draft: replies.draft,
    stop: replies.stop,
    applyHeld: held.applyHeld,
    discardHeld: held.discardHeld,
    newConversation: replies.newConversation,
    conversation: replies.conversation,
    answer: replies.answer,
    openLink: replies.openLink,
    addCost: settings.addCost,
  };
}
