import { randomUUID } from "node:crypto";
import { t } from "@webforge/i18n/main";
import { linkToOpen } from "../../shared/assistant-links.js";
import type {
  AssistantErrorCode,
  ConversationTurn,
  QuestionAnswer,
  ReplyQuestion,
} from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import { logFailure } from "../log.js";
import { recordUsage } from "../usage.js";
import type {
  AssistantHeld,
  AssistantHeldOptions,
  RepliesForHeld,
  ToolConnection,
} from "./assistant-held.js";
import type { ReplyOutcome, Selection } from "./assistant-loop.js";
import type { EndpointResult } from "./assistant-providers.js";
import { type AssistantSettings, monthOf } from "./assistant-settings.js";
import { streamChat } from "./chat-client.js";

/**
 * The assistant's replies (6.9b, #2004): each site's conversation, kept in memory only, the reply
 * under way and the question it waits on, the one-off drafts of 6.9d's writing help (#873), and
 * the safety version saved before a conversation's first change (S20). The held changes are
 * `assistant-held.ts`'s.
 */

/** How long a draft waits for the model before giving up: a local model on a slow computer. */
const DRAFT_TIMEOUT_MS = 120_000;

/**
 * What came of saving the safety version: `saved` with its id; `held` when one from the last few
 * minutes holds the site from before already; `failed` when none could be saved.
 */
export type SafetySave =
  | { readonly status: "saved"; readonly versionId: string }
  | { readonly status: "held" }
  | { readonly status: "failed" };

/** What the checks before sending found: the site's project id, or why nothing may be sent. */
export type Preflight =
  | { readonly status: "ok"; readonly project: string }
  | { readonly status: AssistantErrorCode };

export type AssistantRepliesOptions = Pick<AssistantHeldOptions, "projectOf" | "emit"> & {
  /** Electron's `net.fetch`, for the system's proxy. */
  readonly fetchFn: typeof fetch;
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
  ) => Promise<ToolConnection>;
  /** Saves a version of `session`'s site named `name` before the assistant's first change (S20). */
  readonly saveVersionBefore: (session: string, name: string) => Promise<SafetySave>;
  /**
   * Closes any question the window is asking for the assistant's commands (D7), unanswered: Stop
   * doesn't wait for the person's answer (6.9b), and isn't their no (5.34).
   */
  readonly cancelQuestions: () => void;
  /** Whether anything of `session`'s site may be sent now. */
  readonly preflight: (session: string) => Promise<Preflight>;
  /** Where model calls go now, with the key and the model. */
  readonly endpoint: () => Promise<EndpointResult>;
  readonly settings: Pick<AssistantSettings, "read" | "addCost">;
  readonly held: Pick<AssistantHeld, "applying" | "hold" | "replace" | "forget" | "dropStale">;
};

/** The replies, and what the held changes ask of them. */
export type AssistantReplies = Pick<
  AssistantService,
  "send" | "draft" | "stop" | "newConversation" | "conversation" | "answer" | "openLink"
> &
  RepliesForHeld & {
    /** Each site's conversation, by project id: in memory only, never written anywhere (§6). */
    readonly conversations: Map<string, ConversationTurn[]>;
  };

/** The assistant's replies, by site. */
export function createAssistantReplies(options: AssistantRepliesOptions): AssistantReplies {
  const { settings } = options;
  const conversations = new Map<string, ConversationTurn[]>();
  /** The sites with a draft under way, by project id. */
  const drafting = new Set<string>();
  /** The replies under way, by their id: Stop aborts one. A site has one at a time. */
  const replies = new Map<string, { readonly project: string; readonly stop: AbortController }>();
  /**
   * The question each reply waits on (5.16), by the reply's id: the site it's for, the call that
   * asked it, and how the answer continues the reply. Gone once answered or the reply ends.
   */
  const waiting = new Map<
    string,
    {
      readonly project: string;
      readonly callId: string;
      readonly answer: (answer: QuestionAnswer) => void;
    }
  >();
  /**
   * Each conversation's safety version (S20), by project id, saved before its first change. One
   * that failed is forgotten, so the next change tries again.
   */
  const safety = new Map<string, Promise<SafetySave>>();

  const replyingIn = (project: string) =>
    [...replies.values()].some((each) => each.project === project);
  const turnOf = (project: string, replyId: string) =>
    conversations.get(project)?.find((each) => each.replyId === replyId);

  /** Puts `question` to the person (5.16): kept in the turn, told to the panel, waited on. */
  const askPerson = (
    run: { readonly session: string; readonly project: string; readonly turn: ConversationTurn },
    question: ReplyQuestion,
  ) => {
    const { session, project, turn } = run;
    turn.questions = [...(turn.questions ?? []), question];
    // Waited on before the panel hears of it, so its answer always finds it.
    const answered = new Promise<QuestionAnswer>((answer) => {
      waiting.set(turn.replyId, { project, callId: question.callId, answer });
    });
    options.emit({ session, type: "question", replyId: turn.replyId, ...question });
    return answered;
  };

  /**
   * The conversation's safety version, saved before its first change (S20, ADR 0026 §1): the
   * reply that saved it says so, and keeps it for a panel opened again.
   */
  const safetyFirst = async (session: string, project: string, turn: ConversationTurn) => {
    const pending = safety.get(project);
    if (pending !== undefined) {
      await pending;
      return;
    }
    const label = t("assistant.version.before");
    const saving = options
      .saveVersionBefore(session, label)
      .catch((): SafetySave => ({ status: "failed" }));
    safety.set(project, saving);
    const saved = await saving;
    if (saved.status === "failed") {
      // Not saved: the next change tries again. The command still runs, as an AI app's does.
      safety.delete(project);
      return;
    }
    // A recent version holds the site from before already: kept for the conversation, unnamed.
    if (saved.status === "held") return;
    const { versionId } = saved;
    turn.safetyVersion = { versionId, label };
    options.emit({ session, type: "safety-version", replyId: turn.replyId, versionId, label });
  };

  /** Runs `turn`'s reply, telling the window as it goes, and keeps how it ended. */
  const reply = async (run: {
    readonly session: string;
    readonly project: string;
    readonly turn: ConversationTurn;
    readonly earlier: readonly ConversationTurn[];
    readonly selection: Selection;
    readonly target: Extract<EndpointResult, { status: "ok" }>;
    readonly signal: AbortSignal;
    /** _Review before applying_ (6.9e): the reply's changes go to a draft, held. */
    readonly staged: boolean;
  }) => {
    const { session, project, turn } = run;
    const { replyId } = turn;
    /** Whether the reply's site is still the one open: another's is never its to read or change. */
    const stillOpen = () => options.projectOf(session) === project;
    // A new reply's stage replaces the last one's in the window: its held changes go.
    options.held.replace(project);
    let outcome: ReplyOutcome;
    try {
      // Loaded with the first reply, never at start-up (#892): the loop brings the commands
      // package, and the MCP service the SDK.
      const { runReply } = await import("./assistant-loop.js");
      const tools = await options.connectTools(
        async () => {
          // The window acts on whichever site it has open: not this reply's, no change is asked.
          if (!stillOpen()) throw new Error("The reply's site isn't open");
          // Held, nothing changes until they're applied: the version is saved then.
          if (!run.staged) await safetyFirst(session, project, turn);
        },
        run.staged ? replyId : undefined,
      );
      try {
        outcome = await runReply({
          fetchFn: options.fetchFn,
          endpoint: run.target.endpoint,
          model: run.target.model,
          tools: tools.client,
          earlier: run.earlier,
          message: turn.message,
          selection: run.selection,
          signal: run.signal,
          stillOpen,
          staged: run.staged,
          ask: (question) => askPerson(run, question),
          addCost: async (usd) => (await settings.addCost(usd)).reached,
          onText: (delta) => {
            turn.reply += delta;
            options.emit({ session, type: "text", replyId, delta });
          },
          onTool: (call) => {
            // How each tool call came out, by the tool's name, in the usage summary (5.40).
            if (call.state !== "running") {
              recordUsage({ kind: "assistantTool", tool: call.tool, state: call.state });
            }
            options.emit({ session, type: "tool", replyId, ...call });
          },
        });
      } finally {
        await tools.close().catch(() => undefined);
      }
    } catch (error) {
      logFailure("Webforge could not finish the assistant's reply", error);
      outcome = { status: "failed", error: "failed", costUsd: null, steps: [], held: [] };
    }
    turn.costUsd = outcome.costUsd;
    turn.steps = [...outcome.steps];
    // Held only while the reply's site is still the one open: a site switch discards them.
    const holds = outcome.held.length > 0 && stillOpen();
    const changes = holds ? outcome.held.map((call) => call.change) : [];
    if (holds) {
      options.held.hold(project, { replyId, session, calls: outcome.held });
      turn.held = changes;
    }
    if (outcome.status === "failed") {
      turn.state = "failed";
      turn.error = outcome.error;
      options.emit({
        session,
        type: "reply-failed",
        replyId,
        error: outcome.error,
        steps: turn.steps,
      });
      return;
    }
    turn.state = "done";
    turn.stop = outcome.stop;
    turn.links = [...outcome.links];
    // What to ask next (5.17): none for a reply whose changes went with its site.
    const suggestions = stillOpen() ? outcome.suggestions : [];
    if (suggestions.length > 0) turn.suggestions = [...suggestions];
    const month = monthOf(await settings.read());
    options.emit({
      session,
      type: "reply-done",
      replyId,
      stop: outcome.stop,
      costUsd: outcome.costUsd,
      month: { spentUsd: month.spentUsd, limitUsd: month.limitUsd },
      steps: turn.steps,
      links: turn.links,
      ...(changes.length > 0 ? { held: changes } : {}),
      ...(suggestions.length > 0 ? { suggestions: [...suggestions] } : {}),
    });
  };

  return {
    conversations,
    replyingIn,
    turnOf,
    safetyFirst,
    settled: (project, replyId, steps = []) => {
      const turns = conversations.get(project) ?? [];
      const index = turns.findIndex((each) => each.replyId === replyId);
      const turn = turns[index];
      if (turn === undefined) return;
      const { held: _settled, ...rest } = turn;
      turns[index] = { ...rest, steps: [...rest.steps, ...steps] };
    },
    send: async (session, text, context) => {
      const checked = await options.preflight(session);
      if (checked.status !== "ok") return { status: checked.status };
      const { project } = checked;
      // One reply at a time for a site, and none while its held changes are being applied.
      if (options.held.applying(project) || replyingIn(project)) return { status: "busy" };
      // Taken before anything is awaited, so a second message can't start a second reply.
      const replyId = randomUUID();
      const stop = new AbortController();
      replies.set(replyId, { project, stop });
      const target = await options.endpoint();
      if (target.status !== "ok") {
        replies.delete(replyId);
        return { status: target.status };
      }
      const turns = conversations.get(project) ?? [];
      conversations.set(project, turns);
      const earlier = [...turns];
      const turn: ConversationTurn = {
        replyId,
        message: text,
        reply: "",
        state: "replying",
        costUsd: null,
        steps: [],
        links: [],
      };
      turns.push(turn);
      options.emit({ session, type: "reply-started", replyId, model: target.model });
      const { reviewBeforeApplying: staged } = await settings.read();
      void reply({
        session,
        project,
        turn,
        earlier,
        selection: context,
        target,
        signal: stop.signal,
        staged,
      })
        .catch((error: unknown) =>
          logFailure("Webforge could not finish the assistant's reply", error),
        )
        .finally(() => {
          replies.delete(replyId);
          // Its question, if one still waits, can't be answered now.
          waiting.delete(replyId);
        });
      return { status: "sending", replyId };
    },
    draft: async (session, request) => {
      const checked = await options.preflight(session);
      if (checked.status !== "ok") return { status: checked.status };
      // One draft at a time for a site: a second ask waits for the first's answer.
      if (drafting.has(checked.project)) return { status: "busy" };
      drafting.add(checked.project);
      try {
        const target = await options.endpoint();
        if (target.status !== "ok") return { status: target.status };
        // Loaded when first used, never at start-up (#892): the site text's rule comes from the
        // commands package, which brings the site components with it.
        const { draftChat, readDraft } = await import("./drafts.js");
        const chat = draftChat(request, target.model, AbortSignal.timeout(DRAFT_TIMEOUT_MS));
        const result = await streamChat(options.fetchFn, target.endpoint, chat, () => undefined);
        // Only a timeout stops a draft: the model didn't answer in time.
        if (result.status === "aborted") return { status: "offline" };
        if (result.status === "failed") return { status: result.error };
        const { costUsd } = result.usage;
        // Counted even when the answer can't be used: the provider has billed it.
        if (costUsd !== null && costUsd > 0) await settings.addCost(costUsd);
        const draft = readDraft(request, result.text);
        return draft === undefined
          ? { status: "provider-error" }
          : {
              status: "ok",
              texts: draft.texts,
              // Each text's flag, when the model flagged any (#1228).
              ...(draft.examples.some(Boolean) ? { examples: draft.examples } : {}),
              costUsd,
            };
      } finally {
        drafting.delete(checked.project);
      }
    },
    stop: async (replyId) => {
      const reply = replies.get(replyId);
      if (reply === undefined) return;
      reply.stop.abort();
      // A command waiting for the person's yes is declined, and the reply ends after it.
      options.cancelQuestions();
    },
    newConversation: async (session) => {
      const project = options.projectOf(session);
      if (project === undefined) return;
      conversations.delete(project);
      // A new conversation's first change saves a version of its own.
      safety.delete(project);
      options.held.forget(project);
    },
    conversation: async (session) => {
      // A panel opened again never shows held changes it can't apply.
      const project = options.held.dropStale(session);
      return project === undefined ? [] : structuredClone(conversations.get(project) ?? []);
    },
    answer: async (session, replyId, callId, answer) => {
      const asked = waiting.get(replyId);
      // Only for the question that reply waits on, from the site it's for.
      if (asked === undefined || asked.callId !== callId) return { status: "not-asked" };
      if (options.projectOf(session) !== asked.project) return { status: "not-asked" };
      waiting.delete(replyId);
      const turn = turnOf(asked.project, replyId);
      if (turn !== undefined) {
        turn.questions = (turn.questions ?? []).map((each) =>
          each.callId === callId ? { ...each, answer } : each,
        );
      }
      asked.answer(answer);
      return { status: "answered" };
    },
    openLink: async (session, replyId, href) => {
      const project = options.projectOf(session);
      const turn = project === undefined ? undefined : turnOf(project, replyId);
      // Only a web address that reply holds, in main's own copy of it.
      const address = turn === undefined ? undefined : linkToOpen(turn, href);
      if (address === undefined) return { status: "refused" };
      try {
        await options.openExternal(address);
        return { status: "opened" };
      } catch {
        return { status: "failed" };
      }
    },
  };
}
