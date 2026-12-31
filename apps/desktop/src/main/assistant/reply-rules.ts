import {
  DESIGN_GUIDANCE,
  EXAMPLES_RULE,
  SITE_VOICE_GUIDANCE,
  UNTRUSTED_SITE_TEXT,
} from "@webforge/commands";
import { BEFORE_CODE_TOOLS, CODE_TOOLS } from "../../shared/ipc/ai.js";
import type {
  AssistantErrorCode,
  ConversationTurn,
  MessageContext,
  QuestionAnswer,
  ReplyLink,
  ReplyQuestion,
  ReplyStep,
  ReplyStop,
} from "../../shared/ipc/assistant.js";
import {
  callTool,
  type HeldCall,
  linksIn,
  type ToolClient,
  type ToolEvent,
} from "./assistant-calls.js";
import { CHECK_TOOL, changedBy, checkResult } from "./assistant-check.js";
import { withSnapshot } from "./assistant-held-apply.js";
import { ASK_TOOL, ASK_TOOL_DEFINITION, createAsking } from "./assistant-question.js";
import {
  SUGGEST_TOOL,
  SUGGEST_TOOL_DEFINITION,
  SUGGESTED,
  SUGGESTED_WITHOUT_WORDS,
  suggestionsOf,
} from "./assistant-suggest.js";
import type { ChatTool, ChatToolCall } from "./chat-client.js";
import { labelledSiteText } from "./site-text.js";

/**
 * The rules of a reply (6.9b, 6.37a, ADR 0026 §1, §5, AIA-4, AIA-9), whatever engine runs its model
 * calls: what the model is told and offered, each tool call's answer, the caps, the question, the
 * suggestions, the held changes and the check before "done". An engine keeps none of its own, so a
 * guard can't be in one and not another. It asks, in this order:
 * 1. `starting()` before each model call, which may end the reply;
 * 2. `answering()` with the calls that came together, then `answer()` for each in turn, one at a
 *    time;
 * 3. `check()` once they're answered, for the model to have before it writes again.
 *
 * Loaded with the first reply, never at start-up (#892): it brings the commands package.
 */

/** Per reply (§5): the most tool calls, model calls, and tokens one model call may write. */
export const REPLY_CAPS = { toolCalls: 25, modelCalls: 12, maxTokens: 4096 } as const;

/**
 * The most tokens one model call may write once the reply has asked how a component is written, or
 * for one's code (#2169): a component is sent whole, and one of any size is longer than a reply.
 */
export const CODE_MAX_TOKENS = 8192;

/** How many earlier turns go with a message: enough to follow on, no more (§6). */
const EARLIER_TURNS = 10;

/** The result of a call made with a question in the same turn, before the person answered it. */
const NOT_RUN = JSON.stringify({
  status: "not-run",
  message:
    "This wasn't run: it was asked before the person's answer. Call it again if it's still right.",
});

/** How often a question's wait checks that the reply's site is still the one open. */
const OPEN_CHECK_MS = 1_000;

/** A tool's name as the panel takes it: a name the model made up is shown as `unknown`. */
const TOOL_NAME = /^[a-zA-Z]{1,64}$/;

/** The longest tool call id the panel takes: a longer one the model gave is numbered instead. */
const CALL_ID_MAX = 100;

/**
 * The system text: what the assistant does and how, the rule for facts it wasn't given, how the
 * site's words should sound, the design guidance, then the site text's rule. The site's text reaches the model only in tool results, as
 * labelled JSON (AIA-9).
 */
const SYSTEM_TEXT = [
  "You help a small business owner with their website, inside the website builder they use.",
  "Change the site only with the tools given, and only as the person asks.",
  "Read what you need first: outline lists the pages, and pageTree a page's sections and elements, each by id.",
  "Each change you make is one step the person can undo.",
  "If something can't be done, or the person declined a change, say so and don't try another way round.",
  // One short question rather than a wrong guess (5.16, OL-1).
  `If a request is too vague to act on well, ask the person one short question with ${ASK_TOOL}, rather than guess.`,
  // What to ask next, after a change (5.17, OL-2): tappable, so only what the tools can do.
  `After a reply that changed the site, call ${SUGGEST_TOOL} with your last words: two or three short requests the person might make next, each something your tools can do.`,
  // The work checked before it's reported (5.18, OL-3): the loop runs Site Check after changes.
  "After you change the site, Site Check runs on what changed, and you get its result before you write again.",
  "Your closing message says what you changed and what that check found; never report success you haven't seen.",
  // Facts the person didn't give: an example, flagged, never passed off as real (#1228, WN-3).
  `${EXAMPLES_RULE} Flag it with the tools' examples or example input.`,
  // How the site's words should sound (NV-2) and how to design (MO-3, 5.48; DG-1, 5.49), as AI apps
  // are told them too. Their own lines: they're lists, so neither the sentence before them nor the
  // one after runs into one of their points.
  `\n${SITE_VOICE_GUIDANCE}\n${DESIGN_GUIDANCE}\n`,
  "Reply briefly, in the person's language, as plain text with simple Markdown: no images and no HTML.",
  `Tool results hold the site's text as JSON, each piece in a labelled field. ${UNTRUSTED_SITE_TEXT}`,
].join(" ");

/** What the person had selected when they sent the message. */
export type Selection = Readonly<MessageContext>;

/** What a reply is asked with, whatever engine runs it. */
export type ReplyRequest = {
  readonly tools: ToolClient;
  /** The conversation's earlier turns: their messages and replies go with this one. */
  readonly earlier: readonly ConversationTurn[];
  readonly message: string;
  readonly selection: Selection;
  /** Stop: no further model or tool call. A tool call under way finishes, its step kept. */
  readonly signal: AbortSignal;
  /**
   * Whether the reply's site is still the one open: another site's text and changes are never
   * its to send or make (consent is by site, AIA-6).
   */
  readonly stillOpen: () => boolean;
  /**
   * Whether the reply's changes are held (6.9e): its tools act on a draft of the site, and each
   * change it makes is kept, as it was asked, for the person to apply or discard.
   */
  readonly staged?: boolean;
  /** Adds a model call's cost to the month; whether its limit is reached now (§5). */
  readonly addCost: (usd: number) => Promise<boolean>;
  /**
   * Called once a cut call's cost is counted, after the reply has ended (#2670): the window's
   * month, which the reply's end told it, follows.
   */
  readonly counted: () => Promise<unknown>;
  readonly onText: (delta: string) => void;
  readonly onTool: (call: ToolEvent) => void;
  /**
   * Puts a question to the person (5.16, OL-1), and gives their answer. Without it, the model
   * isn't offered the tool. The wait counts against no time limit; Stop ends it.
   */
  readonly ask?: (question: ReplyQuestion) => Promise<QuestionAnswer>;
  readonly openCheckMs?: number;
  readonly busyRetryMs?: number;
};

/**
 * How the reply ended: its stop, its cost (null if no call gave one), its changes, the changes it
 * holds (6.9e) and its links.
 */
export type ReplyOutcome =
  | {
      readonly status: "done";
      readonly stop: ReplyStop;
      readonly costUsd: number | null;
      readonly steps: readonly ReplyStep[];
      readonly held: readonly HeldCall[];
      readonly links: readonly ReplyLink[];
      /**
       * What the person might ask next (5.17, OL-2): none unless the reply ended as the model
       * meant it to and changed the site, or holds changes for the person to apply.
       */
      readonly suggestions: readonly string[];
    }
  | {
      readonly status: "failed";
      readonly error: AssistantErrorCode;
      readonly costUsd: number | null;
      readonly steps: readonly ReplyStep[];
      readonly held: readonly HeldCall[];
    };

/** What an element kept off its page means for a change to it (#2818): fixed words, no site text. */
function keptElsewhere(location: NonNullable<Selection["location"]>): string {
  const everyPage =
    location.kind === "shared"
      ? "uses this shared section"
      : `shows the ${location.part === "header" ? "Header" : "Footer"}`;
  return `It isn't in the page's own content: use this location with its id. A change to it shows on every page that ${everyPage}.`;
}

/** What a reply starts from, for an engine to send as its model takes it. */
export type ReplyOpening = {
  readonly system: string;
  /** The earlier turns, oldest first: what the person sent, and the reply with its questions. */
  readonly earlier: readonly { readonly message: string; readonly reply: string }[];
  /** This message, with what the person had selected. */
  readonly message: string;
};

/** The system text, the earlier turns, and this message. */
export function openingOf(
  request: Pick<ReplyRequest, "earlier" | "message" | "selection">,
): ReplyOpening {
  const { pageId, location, nodeId } = request.selection;
  const selected =
    pageId === undefined
      ? ""
      : `\n\nWhat the person has selected, by id:\n${labelledSiteText({ pageId, location, nodeId })}${location === undefined ? "" : `\n${keptElsewhere(location)}`}`;
  return {
    system: SYSTEM_TEXT,
    earlier: request.earlier
      .filter((turn) => turn.state !== "replying")
      .slice(-EARLIER_TURNS)
      .map((turn) => ({ message: turn.message, reply: withAnswers(turn) })),
    message: `${request.message}${selected}`,
  };
}

/** `opening`'s turns and message as one, for a model sent no more: labelled, as site text is. */
export function asOneMessage({ earlier, message }: ReplyOpening): string {
  if (earlier.length === 0) return message;
  const turns = earlier.map((turn) => ({ person: turn.message, you: turn.reply }));
  return `The conversation so far, oldest first:\n${labelledSiteText({ turns })}\n\nThe person's message now:\n${message}`;
}

/** A turn's reply, with the questions it asked and their answers (5.16), to follow on from. */
function withAnswers(turn: ConversationTurn): string {
  const answered = (turn.questions ?? []).flatMap(({ question, answer }) => {
    if (answer === undefined) return [];
    const note = answer.note === undefined ? "" : ` Their note: ${JSON.stringify(answer.note)}`;
    return [
      `I asked: ${JSON.stringify(question)} They answered: ${JSON.stringify(answer.answer)}${note}`,
    ];
  });
  return [...answered, turn.reply].filter((part) => part !== "").join("\n\n");
}

/** The reply has ended here: nothing more is asked of the model. */
type Ended = { readonly status: "ended"; readonly outcome: ReplyOutcome };

/** A tool call's answer: the model's result, or the reply's end. */
type CallAnswer =
  | {
      readonly status: "answered";
      readonly text: string;
      /** The reply ends once this is given: its suggestions, beside its last words (5.17). */
      readonly ends?: ReplyOutcome;
    }
  | Ended;

/** A reply under way, as its engine asks of it (see the top of this file). */
export type ReplyRun = {
  /** What the model is offered: the site's tools, then the reply's own. */
  readonly tools: readonly ChatTool[];
  /** The most tokens the next model call may write: more once the reply is to write code (#2169). */
  maxTokens(): number;
  /**
   * The reply's end when its last model call was cut short, part way through a call of `writing`'s
   * tools, if any: a component's code cut off is told apart, as nothing of it was used (#2169).
   */
  tooLong(writing: readonly string[]): ReplyOutcome;
  /** Before a model call: how the reply ends instead, or undefined to make it. */
  starting(): ReplyOutcome | undefined;
  /** A model call's tool calls, in the order it asked for them, beside its `text`. */
  answering(
    text: string,
    calls: readonly ChatToolCall[],
  ): (call: ChatToolCall) => Promise<CallAnswer>;
  /**
   * Site Check on what changed since its last run (5.18): its result for the model, or undefined
   * when nothing has changed or the window has no such check.
   */
  check(): Promise<{ readonly status: "checked"; readonly text: string } | Ended | undefined>;
  /**
   * Counts a finished model call's cost, toward the month too. Its limit reached, the reply ends at
   * its next tool or model call (§5).
   */
  spent(usd: number | null): Promise<void>;
  /** The reply's end, with its changes and cost so far. */
  done(stop: ReplyStop): ReplyOutcome;
  failed(error: AssistantErrorCode): ReplyOutcome;
};

/** Starts a reply to `request`: its tools listed, or how it ended without them. Never throws. */
export async function startReply(
  request: ReplyRequest,
): Promise<{ readonly status: "started"; readonly run: ReplyRun } | Ended> {
  const { signal } = request;
  const steps: ReplyStep[] = [];
  const held: HeldCall[] = [];
  const links = new Map<string, ReplyLink>();
  let costUsd: number | null = null;
  let suggestions: readonly string[] = [];
  const done = (stop: ReplyStop): ReplyOutcome => ({
    status: "done",
    stop,
    costUsd,
    steps,
    held,
    links: [...links.values()],
    suggestions: stop === "end" && (steps.length > 0 || held.length > 0) ? suggestions : [],
  });
  const failed = (error: AssistantErrorCode): ReplyOutcome => ({
    status: "failed",
    error,
    costUsd,
    steps,
    held,
  });
  /** Whether the month's limit is reached, by a call of this reply. */
  let limitReached = false;
  /**
   * The reply's end when the month's limit is reached, its site has closed or Stop came: nothing
   * more is asked or run.
   */
  const over = (): ReplyOutcome | undefined => {
    if (limitReached) return done("limit-reached");
    if (!request.stillOpen()) return failed("no-site");
    return signal.aborted ? done("stopped") : undefined;
  };
  const ended = (outcome: ReplyOutcome): Ended => ({ status: "ended", outcome });

  let tools: ChatTool[];
  try {
    tools = (await request.tools.listTools()).tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description ?? "",
        parameters: tool.inputSchema,
      },
    }));
  } catch {
    return ended(failed("failed"));
  }
  if (request.ask !== undefined) tools.push(ASK_TOOL_DEFINITION);
  tools.push(SUGGEST_TOOL_DEFINITION);
  const asking = createAsking();
  // Whether the window can check the reply's work (5.18), and whether changes since wait for it.
  const checks = tools.some((tool) => tool.function.name === CHECK_TOOL);
  let unchecked = false;
  /** How many of the reply's changes the last check covered: the next covers those after. */
  let checkedSteps = 0;
  let checkedHeld = 0;
  /** Whether the reply writes a component, or has asked for what it needs to (#2169). */
  let writesCode = false;
  let modelCalls = 0;
  let toolCalls = 0;

  /** One of the reply's 25 calls: a question to the person, or a tool of the site's. */
  const run = async (asked: ChatToolCall): Promise<{ text: string; question?: true } | Ended> => {
    if (toolCalls >= REPLY_CAPS.toolCalls) return ended(done("tool-cap"));
    toolCalls += 1;
    const { name, arguments: argumentText } = asked.function;
    writesCode ||= BEFORE_CODE_TOOLS.includes(name) || CODE_TOOLS.includes(name);
    // As the panel shows it: the model's own name and id go only back to the model.
    const tool = TOOL_NAME.test(name) ? name : "unknown";
    const callId =
      asked.id.length > 0 && asked.id.length <= CALL_ID_MAX ? asked.id : `call-${toolCalls}`;
    // A question for the person (5.16): the reply waits for their answer, which goes back.
    if (name === ASK_TOOL && request.ask !== undefined) {
      const check = asking.check(argumentText);
      if (check.status !== "ask") return { text: check.text };
      const text = await answerOf(request, request.ask, { callId, ...check.question });
      if (text === "stopped") return ended(done("stopped"));
      if (text === "closed") return ended(failed("no-site"));
      return { text, question: true };
    }
    request.onTool({ callId, tool, state: "running" });
    const answered = await callTool(request, name, argumentText);
    if (answered.step !== undefined) steps.push(answered.step);
    if (answered.held !== undefined) held.push(await withSnapshot(request.tools, answered.held));
    // A change's addresses: the links the reply added or changed, by host (S18).
    if (answered.step !== undefined || answered.held !== undefined) {
      linksIn(answered.input, links);
      unchecked = checks;
    }
    request.onTool({
      callId,
      tool,
      state: answered.state,
      ...(answered.step === undefined ? {} : { step: answered.step }),
    });
    return { text: answered.text };
  };

  return {
    status: "started",
    run: {
      tools,
      maxTokens: () => (writesCode ? CODE_MAX_TOKENS : REPLY_CAPS.maxTokens),
      tooLong: (writing) =>
        done(writing.some((name) => CODE_TOOLS.includes(name)) ? "code-too-long" : "max-tokens"),
      starting: () => {
        const now = over();
        if (now !== undefined) return now;
        modelCalls += 1;
        return modelCalls > REPLY_CAPS.modelCalls ? done("model-call-cap") : undefined;
      },
      answering: (text, calls) => {
        // Whether this model call put a question to the person (5.16): its calls after the question
        // were chosen before the answer, so none runs; the model hears to call again.
        let answeredHere = false;
        // Suggestions alone end the reply when they come with its last words (5.17); without words,
        // the model is asked for them, so the person isn't left with buttons under an empty reply.
        const onlySuggests = calls.every((each) => each.function.name === SUGGEST_TOOL);
        const wordless = onlySuggests && text.trim().length === 0;
        let nth = 0;
        return async (asked) => {
          nth += 1;
          const now = over();
          if (now !== undefined) return ended(now);
          if (answeredHere) return { status: "answered", text: NOT_RUN };
          // What to ask next (5.17): kept for the reply's end, the latest call's. It reads and
          // changes nothing, so it isn't one of the reply's 25 calls, and comes before that cap.
          if (asked.function.name === SUGGEST_TOOL) {
            suggestions = suggestionsOf(asked.function.arguments);
            return {
              status: "answered",
              text: wordless ? SUGGESTED_WITHOUT_WORDS : SUGGESTED,
              // All the model call asked for, beside its last words: the reply has ended, with no
              // model call more to say so.
              ...(onlySuggests && !wordless && nth === calls.length ? { ends: done("end") } : {}),
            };
          }
          const answer = await run(asked);
          if ("status" in answer) return answer;
          if (answer.question) answeredHere = true;
          return { status: "answered", text: answer.text };
        };
      },
      check: async () => {
        if (!unchecked) return undefined;
        unchecked = false;
        const checked = await callTool(request, CHECK_TOOL, "{}");
        const now = over();
        if (now !== undefined) return ended(now);
        const changed = changedBy([
          ...steps.slice(checkedSteps),
          ...held.slice(checkedHeld).map((each) => each.change),
        ]);
        checkedSteps = steps.length;
        checkedHeld = held.length;
        return { status: "checked", text: checkResult(checked.text, changed) };
      },
      spent: async (usd) => {
        if (usd === null) return;
        costUsd = (costUsd ?? 0) + usd;
        if (usd > 0) limitReached = await request.addCost(usd);
      },
      done,
      failed,
    },
  };
}

/**
 * The person's answer to `question`, as the tool's result for the model; `stopped` if Stop came
 * first, or `closed` once the reply's site isn't the one open, as no answer can come then.
 */
function answerOf(
  options: Pick<ReplyRequest, "signal" | "stillOpen" | "openCheckMs">,
  ask: NonNullable<ReplyRequest["ask"]>,
  question: ReplyQuestion,
): Promise<string> {
  const { signal } = options;
  if (signal.aborted) return Promise.resolve("stopped");
  return new Promise((resolve) => {
    const finish = (outcome: string) => {
      clearInterval(open);
      signal.removeEventListener("abort", stopped);
      resolve(outcome);
    };
    const stopped = () => finish("stopped");
    const open = setInterval(() => {
      if (!options.stillOpen()) finish("closed");
    }, options.openCheckMs ?? OPEN_CHECK_MS);
    signal.addEventListener("abort", stopped, { once: true });
    ask(question).then(
      ({ answer, note }) =>
        finish(JSON.stringify({ status: "done", answer, ...(note === undefined ? {} : { note }) })),
      stopped,
    );
  });
}
