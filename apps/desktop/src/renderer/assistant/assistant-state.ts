import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  AssistantApi,
  AssistantErrorCode,
  AssistantEvent,
  AssistantStatus,
  ConversationTurn,
  HeldChange,
  MessageContext,
  QuestionAnswer,
  ReplyLink,
  ReplyQuestion,
  ReplyStep,
} from "../../shared/ipc/assistant.js";
import { callMain } from "../call-main.js";
import { reportFailure } from "../log.js";
import { type ConsentReach, reachOf } from "./Consent.js";
import type { TurnView } from "./ConversationView.js";
import type { HeldOutcome, HeldProblem } from "./HeldCard.js";
import { createLatestPress } from "./latest-press.js";

/** What was selected when a message was written (ADR 0026 §6), by the id the canvas shows it by. */
export type Selected = { readonly pageId?: string; readonly nodeId?: string };

/** A question a reply asked the person (5.16), with their answer once given. */
export type PanelQuestion = ReplyQuestion & { readonly answer?: QuestionAnswer | undefined };

/** A turn as the panel shows it: the conversation view's, with what the review card needs. */
type PanelTurn = TurnView & {
  /** The questions it asked the person (5.16, OL-1). */
  readonly questions: readonly PanelQuestion[];
  readonly steps: readonly ReplyStep[];
  readonly links: readonly ReplyLink[];
  /** The changes it holds for the person to apply (6.9e, _Review before applying_). */
  readonly held: readonly HeldChange[];
  /** Why it holds none any more, if they were dropped rather than applied. */
  readonly heldOutcome?: HeldOutcome | undefined;
  /** Why its held changes, still waiting, weren't applied or discarded as the person asked. */
  readonly heldProblem?: HeldProblem | undefined;
  /** Held changes it couldn't make when they were applied, as the site had changed. */
  readonly refused?: readonly HeldChange[] | undefined;
  /** What the person might ask next (5.17, OL-2): none unless it changed the site. */
  readonly suggestions: readonly string[];
};

/** What the assistant's panel shows for the site open in the window. */
type AssistantPanelState = {
  /** What the panel opens with couldn't be read (#3085): said, with a way to read it again. */
  readonly loadFailed: boolean;
  /** The app's: on or off, provider, model, the month's spend. Unknown until it has loaded. */
  readonly status: AssistantStatus | undefined;
  /** This site's consent (ADR 0026 §4); unknown until it has loaded. */
  readonly site: { readonly asked: boolean; readonly allowed: boolean } | undefined;
  /**
   * Where requests went when the site's answer couldn't be kept (#2749): said where it was given
   * until it's given again or another press has its say ({@link NOTHING_FAILED}), and only while the
   * question is about the same place, as a change of where requests go asks it afresh
   * ({@link reachOf}, which words the question). A message that goes by itself leaves it said, and so
   * do Apply Changes and Discard, which send one, unless they fail: main still has the old answer.
   */
  readonly siteFailed: ConsentReach | undefined;
  readonly turns: readonly PanelTurn[];
  /** The reply under way, if any: one at a time per site. */
  readonly replying: string | undefined;
  /** Stop couldn't reach main (#3085): said until it's pressed again or the reply ends. */
  readonly stopFailed: boolean;
  /** New Conversation couldn't be made (#3085): said until it's pressed again or a message goes. */
  readonly newFailed: boolean;
  /** Why the last message wasn't sent, until the next one is. */
  readonly refused: AssistantErrorCode | undefined;
  /** The version saved before this conversation's first change (S20), for the review card. */
  readonly safetyVersionId: string | undefined;
  /** The reply whose held changes are being applied (6.9e). */
  readonly applying: string | undefined;
  /** The question whose answer is on its way to main (5.16), by its call's id. */
  readonly answering: string | undefined;
  /**
   * Why the last answer to a question wasn't taken (#3085): it can be sent again (`failed`), until
   * the reply ends, or the reply waits for none any more (`not-asked`), until a message is sent.
   */
  readonly answerFailed: "failed" | "not-asked" | undefined;
  /**
   * A message sent while a reply was under way (5.19, OL-4): held, and sent by itself when the
   * reply finishes, with what was selected when it was written.
   */
  readonly waiting:
    | {
        readonly text: string;
        readonly context: Selected;
        /**
         * The reply finished holding changes for the person to review (6.9e): the message waits
         * until they're applied or discarded, as sending it would drop them unseen.
         */
        readonly afterChanges?: true;
      }
    | undefined;
  /**
   * A held message given back to the box, unsent: the reply failed or was stopped, or the person
   * chose to edit it. The panel puts it in the box, then takes it ({@link AssistantPanelModel.taken}).
   */
  readonly returned: string | undefined;
  /**
   * An example request to try (5.21, OL-8), from *Things You Can Ask*: the panel puts it in the
   * box, unsent, and focuses the box, then takes it ({@link AssistantPanelModel.tryTaken}).
   */
  readonly tried: string | undefined;
};

/** A reply the conversation keeps, as the panel shows it: its steps are its tool calls that changed something. */
function panelTurn(turn: ConversationTurn): PanelTurn {
  return {
    ...turn,
    held: turn.held ?? [],
    questions: turn.questions ?? [],
    suggestions: turn.suggestions ?? [],
    tools: turn.steps.map((step) => ({ callId: step.entryId, state: "done" as const, step })),
  };
}

/**
 * The question the reply under way waits on (5.16): its last, while unanswered. What the person
 * types in the box answers it.
 */
export function questionWaiting(
  turns: readonly PanelTurn[],
  replying: string | undefined,
): (PanelQuestion & { readonly replyId: string }) | undefined {
  if (replying === undefined) return undefined;
  const last = turns.find((each) => each.replyId === replying)?.questions.at(-1);
  return last === undefined || last.answer !== undefined
    ? undefined
    : { ...last, replyId: replying };
}

/** The panel's state, and what changes it. */
export type AssistantPanelModel = {
  readonly state: StoreApi<AssistantPanelState>;
  /** Reads what the panel opens with again, after it couldn't be (`loadFailed`). */
  readonly load: () => Promise<void>;
  /**
   * Sends a message with what's selected; nothing while a reply is under way or a message is on
   * its way. Whether main took it: a refused message stays for the person to send again.
   */
  readonly send: (text: string, context: Selected) => Promise<boolean>;
  readonly stop: () => Promise<void>;
  /**
   * Holds a message sent while a reply is under way (5.19, OL-4), to send when it finishes; one
   * sent while another is held is added to it, so nothing typed is lost.
   */
  readonly hold: (text: string, context: Selected) => void;
  /** Gives the held message back to the box to edit (`returned`), unsent. */
  readonly editWaiting: () => void;
  /** Drops the held message, unsent. */
  readonly removeWaiting: () => void;
  /** The panel has put `returned` in the box. */
  readonly taken: () => void;
  /** Puts an example request in the box to try (`tried`), unsent (5.21). */
  readonly tryExample: (text: string) => void;
  /** The panel has put `tried` in the box. */
  readonly tryTaken: () => void;
  readonly newConversation: () => Promise<void>;
  /** This site's yes or no (ADR 0026 §4), kept on this computer by main. */
  readonly answerSite: (allowed: boolean) => Promise<void>;
  /**
   * Asks main to open a link from a reply in the browser: `href` as the reply wrote it. Main opens
   * only a web address its copy of that reply holds; a call it couldn't answer is *failed*.
   */
  readonly openLink: (replyId: string, href: string) => Promise<"opened" | "refused" | "failed">;
  /** Applies reply `replyId`'s held changes (6.9e): each then an undo step, as if made at once. */
  readonly applyHeld: (replyId: string) => Promise<void>;
  /** Discards reply `replyId`'s held changes (6.9e): the site stays as it is. */
  readonly discardHeld: (replyId: string) => Promise<void>;
  /**
   * Answers the question `callId` that reply `replyId` waits on (5.16): whether main took it. The
   * reply goes on with it; an answer it didn't take (the reply has stopped) stays for the box.
   */
  readonly answer: (replyId: string, callId: string, answer: QuestionAnswer) => Promise<boolean>;
  /** Stops following main's events. */
  readonly dispose: () => void;
};

/**
 * What the panel last said couldn't be done, no longer said: a short panel has room for one such
 * line beside a waiting message (#3134), so a press that starts something clears them all, and so
 * does one that fails, as another may have failed since it was pressed.
 */
const NOTHING_FAILED = {
  refused: undefined,
  newFailed: false,
  siteFailed: undefined,
  answerFailed: undefined,
} satisfies Partial<AssistantPanelState>;

/**
 * The assistant's panel's state for one site (6.9c, ADR 0026 §7): the app's status, this site's
 * consent and its conversation, loaded from main and kept up to date from its events. A reply's
 * events count only for this site's session; the app's (`status`, `limit`) count whatever the site.
 *
 * `contextOf` says what main is told of what was selected. It's asked as each message is sent, not
 * as it's written: one held until a reply ends goes to a site that reply may have changed (#2818).
 */
export function createAssistantPanel(
  api: AssistantApi,
  session: string,
  contextOf: (selected: Selected) => MessageContext,
): AssistantPanelModel {
  const state = createStore<AssistantPanelState>(() => ({
    loadFailed: false,
    status: undefined,
    site: undefined,
    siteFailed: undefined,
    turns: [],
    replying: undefined,
    stopFailed: false,
    newFailed: false,
    refused: undefined,
    safetyVersionId: undefined,
    applying: undefined,
    answering: undefined,
    answerFailed: undefined,
    waiting: undefined,
    returned: undefined,
    tried: undefined,
  }));
  /** The replies whose held changes the person discarded: others' were dropped for a newer one. */
  const discarding = new Set<string>();
  /** What the person sent, until its reply's first event names it. */
  let sending: string | undefined;
  // The calls of each control that can be pressed again meanwhile: only its latest press's failure
  // is said.
  const siteAnswers = createLatestPress();
  const stops = createLatestPress();
  const newConversations = createLatestPress();
  /** Apply Changes and Discard share the card's one place to say it. */
  const settlings = createLatestPress();
  /**
   * Replies loaded while under way: words streamed between main's copy and the panel's may be
   * missing, so each is read again once it ends (#993 review).
   */
  const loadedMidStream = new Set<string>();
  /** Takes a reply's whole text from main's copy of the conversation. */
  const reread = (replyId: string) => {
    if (!loadedMidStream.delete(replyId)) return;
    void api
      .conversation(session)
      .then((turns) => {
        const kept = turns.find((each) => each.replyId === replyId);
        if (kept !== undefined) turn(replyId, (each) => ({ ...each, reply: kept.reply }));
      })
      .catch((error: unknown) => {
        // said: assistant.reply.partMissing
        reportFailure("assistant.reread", error);
        turn(replyId, (each) => ({ ...each, partMissing: true }));
      });
  };
  const turn = (replyId: string, change: (turn: PanelTurn) => PanelTurn) =>
    state.setState(({ turns }) => ({
      turns: turns.map((each) => (each.replyId === replyId ? change(each) : each)),
    }));
  const ensure = (replyId: string, message: string) =>
    state.setState(({ turns }) =>
      turns.some((each) => each.replyId === replyId)
        ? {}
        : {
            replying: replyId,
            stopFailed: false,
            turns: [
              ...turns,
              {
                replyId,
                message,
                reply: "",
                state: "replying",
                costUsd: null,
                tools: [],
                steps: [],
                links: [],
                held: [],
                questions: [],
                suggestions: [],
              },
            ],
          },
    );
  /** Settles the card of held changes that main has none of any more. */
  const goneFromMain = (replyId: string) => {
    turn(replyId, (each) =>
      each.held.length === 0
        ? each
        : { ...each, held: [], heldProblem: undefined, heldOutcome: "unavailable" },
    );
    if (state.getState().waiting?.afterChanges === true) releaseWaiting(true);
  };
  /** The reply under way has ended: what couldn't be done to it meanwhile is said no more. */
  const ended = (replyId: string) =>
    state.setState(({ replying, answerFailed }) =>
      replying === replyId
        ? {
            replying: undefined,
            stopFailed: false,
            answerFailed: answerFailed === "failed" ? undefined : answerFailed,
          }
        : {},
    );
  const onEvent = (event: AssistantEvent) => {
    if (event.type === "status") {
      state.setState({ status: event.status });
      return;
    }
    if (event.type === "limit") {
      state.setState(({ status }) =>
        status === undefined
          ? {}
          : {
              status: {
                ...status,
                month: {
                  ...status.month,
                  ...event.month,
                  warned: true,
                  reached: status.month.reached || event.level === "reached",
                },
              },
            },
      );
      return;
    }
    if (event.session !== session) return;
    switch (event.type) {
      case "reply-started":
        ensure(event.replyId, sending ?? "");
        return;
      case "text":
        turn(event.replyId, (each) => ({ ...each, reply: each.reply + event.delta }));
        return;
      case "tool":
        turn(event.replyId, (each) => {
          const tool = { callId: event.callId, state: event.state, step: event.step };
          const known = each.tools.some((call) => call.callId === event.callId);
          return {
            ...each,
            tools: known
              ? each.tools.map((call) => (call.callId === event.callId ? tool : call))
              : [...each.tools, tool],
          };
        });
        return;
      case "question": {
        const { callId, question, answers } = event;
        turn(event.replyId, (each) =>
          each.questions.some((asked) => asked.callId === callId)
            ? each
            : { ...each, questions: [...each.questions, { callId, question, answers }] },
        );
        return;
      }
      case "safety-version":
        state.setState({ safetyVersionId: event.versionId });
        return;
      case "reply-done":
        turn(event.replyId, (each) => ({
          ...each,
          state: "done",
          stop: event.stop,
          costUsd: event.costUsd,
          steps: event.steps,
          links: event.links,
          held: event.held ?? [],
          suggestions: event.suggestions ?? [],
        }));
        reread(event.replyId);
        ended(event.replyId);
        state.setState(({ status }) => ({
          ...(status === undefined
            ? {}
            : { status: { ...status, month: { ...status.month, ...event.month } } }),
        }));
        if ((event.held ?? []).length > 0) {
          // Holding changes to review (6.9e): a new message would replace them, unseen, so the
          // waiting one goes once they're applied or discarded.
          state.setState(({ waiting }) =>
            waiting === undefined ? {} : { waiting: { ...waiting, afterChanges: true } },
          );
        } else {
          // Stopped, or out of the month's budget: not finished, so its held message isn't sent.
          releaseWaiting(event.stop !== "stopped" && event.stop !== "limit-reached");
        }
        return;
      case "held":
        turn(event.replyId, (each) =>
          // Nothing held to drop: a panel opened again after main dropped them itself (#1063).
          event.state === "discarded" && each.held.length === 0
            ? each
            : {
                ...each,
                held: [],
                heldProblem: undefined,
                steps: [...each.steps, ...event.steps],
                ...(event.state === "applied"
                  ? // Applied after all, whatever a Discard pressed meanwhile was told.
                    { refused: event.refused, heldOutcome: undefined }
                  : { heldOutcome: discarding.delete(event.replyId) ? "discarded" : "replaced" }),
              },
        );
        state.setState(({ applying }) => ({
          applying: applying === event.replyId ? undefined : applying,
        }));
        // The changes it waited on have been applied or discarded: now it goes.
        if (state.getState().waiting?.afterChanges === true) releaseWaiting(true);
        return;
      case "reply-failed":
        turn(event.replyId, (each) => ({
          ...each,
          state: "failed",
          error: event.error,
          steps: event.steps,
        }));
        reread(event.replyId);
        ended(event.replyId);
        releaseWaiting(false);
        return;
    }
  };
  /**
   * Sends a message with what's selected; nothing while a reply is under way or a message is on
   * its way. Whether main took it: a refused message stays for the person to send again. `pressed`
   * when the person sends it, not when one held goes by itself: what Stop Using couldn't do stays
   * said then.
   */
  const send = async (text: string, context: Selected, pressed = false): Promise<boolean> => {
    if (state.getState().replying !== undefined || sending !== undefined || text.trim() === "") {
      return false;
    }
    sending = text;
    const only = (refused?: AssistantErrorCode) =>
      state.setState(({ siteFailed }) => ({
        ...NOTHING_FAILED,
        refused,
        ...(pressed ? {} : { siteFailed }),
      }));
    only();
    try {
      const result = await api.send(session, text, contextOf(context));
      if (result.status === "sending") {
        ensure(result.replyId, text);
        return true;
      }
      only(result.status);
      return false;
    } catch (error) {
      // Main couldn't take it: said as any failure, logged without content.
      // said: assistant.error.failed
      reportFailure("assistant.send", error);
      only("failed");
      return false;
    } finally {
      sending = undefined;
    }
  };
  /**
   * A reply ended (5.19, OL-4): the held message is sent if it finished, or given back to the box,
   * unsent, if it failed or was stopped, or if main didn't take it.
   */
  const releaseWaiting = (finished: boolean) => {
    const { waiting } = state.getState();
    if (waiting === undefined) return;
    state.setState({ waiting: undefined });
    const giveBack = () =>
      state.setState(({ returned }) => ({
        returned: returned === undefined ? waiting.text : `${waiting.text}\n\n${returned}`,
      }));
    if (!finished) {
      giveBack();
      return;
    }
    void send(waiting.text, waiting.context).then((taken) => {
      if (!taken) giveBack();
    });
  };
  const unsubscribe = api.onEvent(onEvent);
  const load = async () => {
    state.setState({ loadFailed: false });
    // said: assistant.loadFailed
    const loaded = await callMain(
      async () => {
        const [status, site, turns] = await Promise.all([
          api.status(),
          api.siteConsent(session),
          api.conversation(session),
        ]);
        // Made ready in here, so an answer that can't be read is a failure to load, and said.
        return { status, site, turns, shown: turns.map(panelTurn) };
      },
      { context: "assistant.load" },
    );
    if (loaded === undefined) {
      // Said in place of Loading…, with a way to try again (#3085).
      state.setState({ loadFailed: true });
      return;
    }
    const { status, site, turns, shown } = loaded;
    for (const each of turns) if (each.state === "replying") loadedMidStream.add(each.replyId);
    state.setState((now) => ({
      status: now.status ?? status,
      site: now.site ?? site,
      // Events that came meanwhile are newer than what was loaded.
      turns: now.turns.length > 0 ? now.turns : shown,
      replying: turns.find((each) => each.state === "replying")?.replyId ?? now.replying,
      // The safety version a reply saved before this conversation's first change (S20).
      safetyVersionId:
        now.safetyVersionId ?? turns.find((each) => each.safetyVersion)?.safetyVersion?.versionId,
    }));
  };
  void load();
  return {
    state,
    load,
    send: (text, context) => send(text, context, true),
    hold: (text, context) => {
      if (text.trim() === "") return;
      state.setState(({ waiting }) => ({
        waiting: {
          text: waiting === undefined ? text : `${waiting.text}\n\n${text}`,
          context,
          ...(waiting?.afterChanges === true ? { afterChanges: true as const } : {}),
        },
      }));
    },
    editWaiting: () => releaseWaiting(false),
    removeWaiting: () => state.setState({ waiting: undefined }),
    taken: () => state.setState({ returned: undefined }),
    tryExample: (text) => state.setState({ tried: text }),
    tryTaken: () => state.setState({ tried: undefined }),
    stop: async () => {
      const replyId = state.getState().replying;
      if (replyId === undefined) return;
      state.setState({ stopFailed: false });
      const { answered, latest } = await stops("assistant.stop", () => api.stop(replyId));
      // Only while there's still that reply to stop.
      if (!answered && latest && state.getState().replying === replyId) {
        state.setState({ stopFailed: true });
      }
    },
    newConversation: async () => {
      const old = new Set(state.getState().turns.map((each) => each.replyId));
      state.setState(NOTHING_FAILED);
      const { answered, latest } = await newConversations("assistant.new", () =>
        api.newConversation(session),
      );
      if (!answered) {
        if (latest) state.setState({ ...NOTHING_FAILED, newFailed: true });
        return;
      }
      // Only what was there when it was pressed: a message sent since is the new conversation's.
      state.setState(({ turns, replying }) => ({
        turns: turns.filter((each) => !old.has(each.replyId)),
        replying: replying === undefined || old.has(replying) ? undefined : replying,
        refused: undefined,
        answerFailed: undefined,
        safetyVersionId: undefined,
      }));
      // The changes a message waited on went with their reply, and nothing says so: it goes back to
      // the box, or it would wait for good.
      if (state.getState().waiting?.afterChanges === true) releaseWaiting(false);
    },
    answerSite: async (allowed) => {
      const { status } = state.getState();
      // The question as it was answered, not as it is when main says no.
      const asked = status === undefined ? undefined : reachOf(status);
      state.setState(NOTHING_FAILED);
      // Recorded only once main has it: a yes the panel shows is one main keeps.
      const { answered, latest } = await siteAnswers("assistant.site", () =>
        api.setSiteConsent(session, allowed),
      );
      if (!answered) {
        // Said where the answer was given (#2749), not only logged: it can be given again. An
        // earlier answer's failure, coming after a later answer, is that one's to say.
        if (latest) state.setState({ ...NOTHING_FAILED, siteFailed: asked ?? undefined });
        return;
      }
      // An earlier answer kept after a later one failed: main has it, and the failure stays said.
      state.setState({
        site: { asked: true, allowed },
        refused: undefined,
        ...(latest ? { siteFailed: undefined } : {}),
      });
    },
    openLink: async (replyId, href) => {
      try {
        return (await api.openLink(session, replyId, href)).status;
      } catch (error) {
        // said: assistant.link.failed
        reportFailure("assistant.link", error);
        return "failed";
      }
    },
    applyHeld: async (replyId) => {
      if (state.getState().applying !== undefined) return;
      state.setState(({ siteFailed }) => ({ ...NOTHING_FAILED, siteFailed, applying: replyId }));
      turn(replyId, (each) => ({ ...each, heldProblem: undefined }));
      const result = await settlings("assistant.apply", () => api.applyHeld(session, replyId));
      const outcome = result.answered ? result.value.status : "failed";
      // Applied, the `held` event has settled the card.
      if (outcome === "applied") return;
      state.setState({ applying: undefined });
      // Gone from main (the site was opened again since), it's settled here, so Apply isn't left
      // doing nothing (#1063's review).
      if (outcome === "nothing-held") goneFromMain(replyId);
      // Main answers with an error only when it made none of them (`assistant-held.ts`), so they can
      // all be applied again.
      else {
        state.setState(NOTHING_FAILED);
        turn(replyId, (each) => ({ ...each, heldProblem: outcome }));
      }
    },
    discardHeld: async (replyId) => {
      discarding.add(replyId);
      state.setState(({ siteFailed }) => ({ ...NOTHING_FAILED, siteFailed }));
      turn(replyId, (each) => ({ ...each, heldProblem: undefined }));
      const { answered, latest } = await settlings("assistant.discard", () =>
        api.discardHeld(session, replyId),
      );
      if (!answered) {
        discarding.delete(replyId);
        if (latest) {
          state.setState(NOTHING_FAILED);
          turn(replyId, (each) => ({ ...each, heldProblem: "not-discarded" }));
        }
        return;
      }
      // Main says nothing when it holds none any more: the `held` event comes before its answer,
      // so a card still waiting has nothing to discard.
      if (discarding.delete(replyId)) goneFromMain(replyId);
    },
    answer: async (replyId, callId, answer) => {
      if (state.getState().answering !== undefined) return false;
      state.setState({ answering: callId, answerFailed: undefined });
      // said: assistant.question.failed
      const result = await callMain(() => api.answer(session, replyId, callId, answer), {
        context: "assistant.answer",
      });
      state.setState({ answering: undefined });
      if (result?.status === "answered") {
        turn(replyId, (each) => ({
          ...each,
          questions: each.questions.map((asked) =>
            asked.callId === callId ? { ...asked, answer } : asked,
          ),
        }));
        return true;
      }
      // A call that failed can be made again, but only while the reply still waits for it.
      const { turns, replying } = state.getState();
      // The conversation has gone on, or started again: it isn't about what's there now.
      if (sending !== undefined || turns.at(-1)?.replyId !== replyId) return false;
      const again = result === undefined && questionWaiting(turns, replying)?.callId === callId;
      state.setState({ answerFailed: again ? "failed" : "not-asked" });
      return false;
    },
    dispose: unsubscribe,
  };
}
