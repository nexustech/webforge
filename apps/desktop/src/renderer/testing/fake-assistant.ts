import { linkToOpen } from "../../shared/assistant-links.js";
import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantApi,
  type AssistantErrorCode,
  type AssistantEvent,
  type AssistantModel,
  type AssistantStatus,
  type ConversationTurn,
  type DraftRequest,
  type DraftResult,
  MONTHLY_LIMIT_DEFAULT_USD,
  type QuestionAnswer,
  type ReplyLink,
  type ReplyStep,
  type ReplyStop,
} from "../../shared/ipc/assistant.js";

/**
 * A stand-in for main's assistant (ADR 0026 §7), for the panel's stories and tests, and for
 * building the panel before 6.9b's loop: it answers each message from a script, as the same
 * events main sends, in the same order.
 */

/** One scripted reply. */
export type FakeReply = {
  /** The reply's text, sent as a few deltas. */
  readonly text?: string;
  /** Each change, as a tool call that made it. */
  readonly steps?: readonly (ReplyStep & { readonly tool?: string })[];
  readonly links?: readonly ReplyLink[];
  /** null: the provider gives no cost, as a local model doesn't. */
  readonly costUsd?: number | null;
  readonly stop?: ReplyStop;
  /** `send` answers this at once, and nothing is sent. */
  readonly refuse?: AssistantErrorCode;
  /** The reply fails part way, after its text and steps. */
  readonly fail?: AssistantErrorCode;
  /** A safety version saved before the first step (S20). */
  readonly safetyVersion?: { readonly versionId: string; readonly label: string };
  /** A question put to the person after the text (5.16): the steps wait for the answer. */
  readonly question?: { readonly question: string; readonly answers: readonly string[] };
  /** What to ask next (5.17): sent, as main does, only when the reply ended and changed something. */
  readonly suggestions?: readonly string[];
};

/** The calls {@link FakeAssistantOptions.fails} can name: those the person makes from a button. */
type FakeFailure =
  | "stop"
  | "newConversation"
  | "applyHeld"
  | "discardHeld"
  | "answer"
  | "cancelSignIn"
  | "setKey"
  | "conversation";

export type FakeAssistantOptions = {
  readonly status?: Partial<AssistantStatus>;
  readonly models?: readonly AssistantModel[];
  /** What each message is answered with. */
  readonly reply?: FakeReply | ((message: string) => FakeReply);
  /** Between events, in milliseconds; 0 sends each on the next tick. */
  readonly delayMs?: number;
  /** Each site's consent: `asked`, `allowed`. */
  readonly siteConsent?: { readonly asked: boolean; readonly allowed: boolean };
  /** A site's answer can't be kept, as when main can't write it (#2749): each one throws. */
  readonly siteConsentFails?: true;
  /** The settings can't be written, as when the disk is full (#2754): each change throws, after a moment. */
  readonly settingsFail?: true;
  /** Calls main can't answer (#3085): each one throws. */
  readonly fails?: readonly FakeFailure[];
  /** A sign-in waits, as it does for the browser or a code, until it's finished or cancelled. */
  readonly signInWaits?: true;
  /** What each draft is answered with (#873); by default, a text for each one asked. */
  readonly draft?: DraftResult | ((request: DraftRequest) => DraftResult);
  /**
   * What each session's conversation holds at the start, as main keeps it from before the panel
   * was drawn (#2663): its tab switched back to, the site's window reopened.
   */
  readonly conversation?: readonly ConversationTurn[];
};

/** The fake's draft when none is scripted: one text, or one per text a business draft asks. */
const defaultDraft = (request: DraftRequest): DraftResult => ({
  status: "ok",
  texts:
    request.kind === "business"
      ? request.texts.map((text) => `${text.role} for ${request.business.name}.`)
      : [`A ${request.kind} drafted by the assistant.`],
  costUsd: 0.01,
});

/** A tested, mid-priced model, as OpenRouter's list would give it. */
export const FAKE_MODEL: AssistantModel = {
  id: "example/model-medium",
  name: "Example Medium",
  maker: "Example AI",
  tested: true,
  zdr: true,
  perReplyUsd: 0.3,
  pricey: false,
};

/** Signed in to OpenRouter, consent given, with {@link FAKE_MODEL} and nothing spent. */
export const FAKE_STATUS: AssistantStatus = {
  enabled: true,
  consentVersion: ASSISTANT_CONSENT_VERSION,
  consentReach: { reach: "openrouter" },
  provider: { kind: "openrouter", signedIn: true },
  reach: "openrouter",
  model: FAKE_MODEL,
  month: { spentUsd: 0, limitUsd: MONTHLY_LIMIT_DEFAULT_USD, warned: false, reached: false },
  reviewBeforeApplying: false,
  allowRetainingModels: false,
  keyNotDeleted: false,
};

/** A provider chosen in a newer version, which this one doesn't know (6.37a): off. */
export const NEWER_VERSION_STATUS: AssistantStatus = {
  ...FAKE_STATUS,
  enabled: false,
  consentReach: { reach: "newer-version" },
  provider: { kind: "newer-version" },
  reach: "newer-version",
};

/** Off, and asking again for the server at `host` (6.9c), with `more`. */
export const serverStatus = (
  host: string,
  more: Partial<AssistantStatus> = {},
): AssistantStatus => ({
  ...FAKE_STATUS,
  enabled: false,
  provider: {
    kind: "server",
    baseUrl: `https://${host}/v1`,
    hasKey: true,
    onLocalNetwork: false,
  },
  reach: "server",
  ...more,
});

const DEFAULT_REPLY: FakeReply = {
  text: "I've rewritten the Hero's heading to say you open on Saturdays.",
  steps: [
    {
      entryId: "fake-entry-1",
      label: "AI (Assistant): Edited Hero text",
      target: { pageId: "home", nodeId: "hero" },
      tool: "updateFields",
    },
  ],
  links: [],
  costUsd: 0.12,
  stop: "end",
};

/**
 * A turn that ended before the panel was drawn, for {@link FakeAssistantOptions.conversation}: what
 * the person sent and the reply's whole text, which changed nothing.
 */
export const earlierTurn = (message: string, reply: string): ConversationTurn => ({
  replyId: crypto.randomUUID(),
  message,
  reply,
  state: "done",
  stop: "end",
  costUsd: 0.02,
  steps: [],
  links: [],
});

/** Splits `text` into a few deltas at word boundaries, as a stream would. */
const deltasOf = (text: string): string[] => text.match(/\S+\s*/g) ?? [];

/** How a sign-in comes out. */
type SignInResult = Awaited<ReturnType<AssistantApi["signIn"]>>;

/** A fake `AssistantApi` (see the top of this file); `emit` sends any event, for a test. */
export function createFakeAssistant(options: FakeAssistantOptions = {}) {
  let status: AssistantStatus = { ...FAKE_STATUS, ...options.status };
  const listeners = new Set<(event: AssistantEvent) => void>();
  const conversations = new Map<string, ConversationTurn[]>();
  /** A session's conversation, starting as {@link FakeAssistantOptions.conversation} holds. */
  const conversationOf = (session: string) => {
    const kept = conversations.get(session);
    if (kept !== undefined) return kept;
    const started = (options.conversation ?? []).map((turn) => structuredClone(turn));
    conversations.set(session, started);
    return started;
  };
  const consent = new Map<string, { asked: boolean; allowed: boolean }>();
  const replying = new Map<
    string,
    {
      session: string;
      stopped: boolean;
      /** The question it waits on (5.16), and how its answer, or Stop, ends the wait. */
      waiting?:
        | { callId: string; resolve: (answer: QuestionAnswer | undefined) => void }
        | undefined;
    }
  >();
  const delayMs = options.delayMs ?? 30;

  const emit = (event: AssistantEvent) => {
    for (const listener of listeners) listener(event);
  };
  /** Changes the status, and says so as main does. */
  const setStatus = (next: AssistantStatus) => {
    status = next;
    emit({ type: "status", status });
    return status;
  };
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, delayMs));
  const written = async () => {
    if (!options.settingsFail) return;
    await pause();
    throw new Error("The settings couldn't be written.");
  };
  /** Throws for a call the options say fails: at once, however slowly the replies are written. */
  const mayFail = async (call: FakeFailure) => {
    if (options.fails?.includes(call) !== true) return;
    throw new Error(`Main couldn't answer ${call}.`);
  };
  /** The sign-in that waits, and what it's told when it ends. */
  let signingIn: ((result: SignInResult) => void) | undefined;
  const endSignIn = (result: SignInResult) => {
    signingIn?.(result);
    signingIn = undefined;
  };
  /** Settles a reply's held changes, as main does, and says so. */
  const settleHeld = (session: string, replyId: string, state: "applied" | "discarded") => {
    const turn = turnOf(session, replyId);
    if (turn?.held === undefined) return false;
    const steps =
      state === "applied"
        ? turn.held.map((change, index) => ({ ...change, entryId: `applied-${index + 1}` }))
        : [];
    delete turn.held;
    turn.steps = [...turn.steps, ...steps];
    emit({ session, type: "held", replyId, state, steps, refused: [] });
    return true;
  };
  const replyTo = (message: string): FakeReply => {
    const reply = options.reply ?? DEFAULT_REPLY;
    return typeof reply === "function" ? reply(message) : reply;
  };
  const turnOf = (session: string, replyId: string) =>
    conversationOf(session).find((turn) => turn.replyId === replyId);

  /** Plays `reply` as main would, and keeps the conversation's turn up to date. */
  const play = async (session: string, replyId: string, reply: FakeReply) => {
    const turn = turnOf(session, replyId);
    const live = replying.get(replyId);
    if (turn === undefined || live === undefined) return;
    const steps: ReplyStep[] = [];
    const finish = (stop: ReplyStop) => {
      replying.delete(replyId);
      const costUsd = reply.costUsd === undefined ? 0.12 : reply.costUsd;
      const spentUsd = status.month.spentUsd + (costUsd ?? 0);
      const reached = spentUsd >= status.month.limitUsd;
      const crossed = reached && !status.month.reached;
      status = { ...status, month: { ...status.month, spentUsd, reached } };
      const month = { spentUsd, limitUsd: status.month.limitUsd };
      Object.assign(turn, { state: "done", stop, costUsd, steps, links: [...(reply.links ?? [])] });
      const suggestions = stop === "end" && steps.length > 0 ? [...(reply.suggestions ?? [])] : [];
      if (suggestions.length > 0) turn.suggestions = suggestions;
      emit({
        session,
        type: "reply-done",
        replyId,
        stop,
        costUsd,
        month,
        steps,
        links: turn.links,
        ...(suggestions.length > 0 ? { suggestions } : {}),
      });
      if (!status.month.warned && spentUsd >= month.limitUsd * 0.8) {
        status = { ...status, month: { ...status.month, warned: true } };
        emit({ type: "limit", level: "warning", month });
      }
      if (crossed) emit({ type: "limit", level: "reached", month });
    };

    emit({ session, type: "reply-started", replyId, model: status.model?.id ?? "" });
    for (const delta of deltasOf(reply.text ?? "")) {
      await pause();
      if (live.stopped) return finish("stopped");
      turn.reply += delta;
      emit({ session, type: "text", replyId, delta });
    }
    if (reply.question !== undefined) {
      await pause();
      if (live.stopped) return finish("stopped");
      const asked = {
        callId: "question-1",
        ...reply.question,
        answers: [...reply.question.answers],
      };
      turn.questions = [asked];
      const answered = new Promise<QuestionAnswer | undefined>((resolve) => {
        live.waiting = { callId: asked.callId, resolve };
      });
      emit({ session, type: "question", replyId, ...asked });
      const answer = await answered;
      live.waiting = undefined;
      if (answer === undefined) return finish("stopped");
      turn.questions = [{ ...asked, answer }];
    }
    for (const [index, { tool = "updateFields", ...step }] of (reply.steps ?? []).entries()) {
      await pause();
      if (live.stopped) return finish("stopped");
      const callId = `call-${index + 1}`;
      if (index === 0 && reply.safetyVersion !== undefined) {
        turn.safetyVersion = { ...reply.safetyVersion };
        emit({ session, type: "safety-version", replyId, ...reply.safetyVersion });
      }
      emit({ session, type: "tool", replyId, callId, tool, state: "running" });
      await pause();
      steps.push(step);
      emit({ session, type: "tool", replyId, callId, tool, state: "done", step });
    }
    await pause();
    if (reply.fail !== undefined) {
      replying.delete(replyId);
      Object.assign(turn, { state: "failed", error: reply.fail, steps });
      return emit({ session, type: "reply-failed", replyId, error: reply.fail, steps });
    }
    finish(live.stopped ? "stopped" : (reply.stop ?? "end"));
  };

  const api: AssistantApi = {
    status: async () => status,
    setEnabled: async (enabled, version) => {
      await written();
      // On or off, no key is left that it couldn't delete.
      const next = { ...status, enabled, keyNotDeleted: false };
      return setStatus(
        enabled
          ? { ...next, consentVersion: version, consentReach: { reach: status.reach } }
          : { ...next, provider: { kind: "openrouter", signedIn: false } },
      );
    },
    deleteKeysLeft: async () => {
      await written();
      return setStatus({ ...status, keyNotDeleted: false });
    },
    update: async (settings) => {
      await written();
      const limitUsd = settings.monthlyLimitUsd ?? status.month.limitUsd;
      return setStatus({
        ...status,
        month: { ...status.month, limitUsd, reached: status.month.spentUsd >= limitUsd },
        allowRetainingModels: settings.allowRetainingModels ?? status.allowRetainingModels,
      });
    },
    signIn: async () => {
      if (options.signInWaits) {
        const result = await new Promise<SignInResult>((resolve) => {
          signingIn = resolve;
        });
        if (result.status !== "signed-in") return result;
      }
      setStatus({ ...status, provider: { kind: "openrouter", signedIn: true } });
      return { status: "signed-in" };
    },
    finishSignIn: async () => {
      endSignIn({ status: "signed-in" });
      return { status: "signed-in" };
    },
    cancelSignIn: async () => {
      await mayFail("cancelSignIn");
      endSignIn({ status: "cancelled" });
      return null;
    },
    // Copilot isn't offered yet (6.37d).
    gitHubCode: async () => ({ status: "not-offered" }),
    gitHubSignedIn: async () => ({ status: "not-offered" }),
    gitHubSignOut: async () => ({ status: "not-offered" }),
    setKey: async () => {
      await mayFail("setKey");
      return { status: "signed-in" };
    },
    models: async () => ({ status: "ok", models: [...(options.models ?? [FAKE_MODEL])] }),
    siteConsent: async (session) =>
      consent.get(session) ?? options.siteConsent ?? { asked: true, allowed: true },
    setSiteConsent: async (session, allowed) => {
      if (options.siteConsentFails) throw new Error("The site's answer couldn't be written.");
      consent.set(session, { asked: true, allowed });
      return null;
    },
    send: async (session, text) => {
      const reply = replyTo(text);
      if (reply.refuse !== undefined) return { status: reply.refuse };
      if ([...replying.values()].some((each) => each.session === session)) {
        return { status: "busy" };
      }
      const replyId = crypto.randomUUID();
      const turns = conversationOf(session);
      turns.push({
        replyId,
        message: text,
        reply: "",
        state: "replying",
        costUsd: null,
        steps: [],
        links: [],
      });
      replying.set(replyId, { session, stopped: false });
      void play(session, replyId, reply);
      return { status: "sending", replyId };
    },
    draft: async (_session, request) => {
      await pause();
      const draft = options.draft ?? defaultDraft;
      return typeof draft === "function" ? draft(request) : draft;
    },
    cancelDraft: async () => null,
    stop: async (replyId) => {
      await mayFail("stop");
      const live = replying.get(replyId);
      if (live === undefined) return null;
      live.stopped = true;
      live.waiting?.resolve(undefined);
      return null;
    },
    answer: async (session, replyId, callId, answer) => {
      await mayFail("answer");
      const live = replying.get(replyId);
      if (live?.session !== session || live.waiting?.callId !== callId) {
        return { status: "not-asked" };
      }
      live.waiting.resolve(answer);
      return { status: "answered" };
    },
    newConversation: async (session) => {
      await mayFail("newConversation");
      // Empty, not gone: a conversation it started with doesn't come back.
      conversations.set(session, []);
      return null;
    },
    conversation: async (session) => {
      await mayFail("conversation");
      return structuredClone(conversationOf(session));
    },
    // Its own replies apply at once (6.9e's staging is main's): it holds only what a conversation
    // it starts with holds.
    applyHeld: async (session, replyId) => {
      await mayFail("applyHeld");
      return { status: settleHeld(session, replyId, "applied") ? "applied" : "nothing-held" };
    },
    discardHeld: async (session, replyId) => {
      await mayFail("discardHeld");
      settleHeld(session, replyId, "discarded");
      return null;
    },
    openLink: async (session, replyId, href) => {
      const turn = turnOf(session, replyId);
      return {
        status: turn !== undefined && linkToOpen(turn, href) !== undefined ? "opened" : "refused",
      };
    },
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return { ...api, emit };
}
