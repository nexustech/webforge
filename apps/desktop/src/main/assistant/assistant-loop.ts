import { DESIGN_GUIDANCE, EXAMPLES_RULE, UNTRUSTED_SITE_TEXT } from "@webforge/commands";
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
import { CHECK_TOOL, changedBy, checkMessages, checkResult } from "./assistant-check.js";
import { withSnapshot } from "./assistant-held-apply.js";
import { ASK_TOOL, ASK_TOOL_DEFINITION, createAsking } from "./assistant-question.js";
import {
  SUGGEST_TOOL,
  SUGGEST_TOOL_DEFINITION,
  SUGGESTED,
  SUGGESTED_WITHOUT_WORDS,
  suggestionsOf,
} from "./assistant-suggest.js";
import {
  type ChatEndpoint,
  type ChatMessage,
  type ChatTool,
  IDLE_MS,
  streamChatWithin,
} from "./chat-client.js";
import { countCut } from "./cut-cost.js";
import { labelledSiteText } from "./site-text.js";

/**
 * One reply of the assistant (6.9b, ADR 0026 §1, §5, AIA-4, AIA-8, AIA-9): model calls, each
 * streamed, and the tool calls they ask for, one at a time, through the MCP client on 4.9's tool
 * layer, until the model answers without one or a cap ends the reply. Loaded with the first reply,
 * never at start-up (#892): it brings the commands package.
 */

/** Per reply (§5): the most tool calls, model calls, and tokens one model call may write. */
export const REPLY_CAPS = { toolCalls: 25, modelCalls: 12, maxTokens: 4096 } as const;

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
 * The system text: what the assistant does and how, the rule for facts it wasn't given, the design
 * guidance, then the site text's rule. The site's text reaches the model only in tool results, as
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
  // How to design, as AI apps are told it too (MO-3, 5.48; DG-1, 5.49). Its own lines: it's a
  // list, so neither the sentence before it nor the one after runs into one of its points.
  `\n${DESIGN_GUIDANCE}\n`,
  "Reply briefly, in the person's language, as plain text with simple Markdown: no images and no HTML.",
  `Tool results hold the site's text as JSON, each piece in a labelled field. ${UNTRUSTED_SITE_TEXT}`,
].join(" ");

/** What the person had selected when they sent the message. */
export type Selection = Readonly<MessageContext>;

export type ReplyOptions = {
  readonly fetchFn: typeof fetch;
  readonly endpoint: ChatEndpoint;
  readonly model: string;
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
  readonly idleMs?: number;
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

/** The messages a reply starts from: the system text, the earlier turns, and this message. */
function opening(options: ReplyOptions): ChatMessage[] {
  const earlier = options.earlier
    .filter((turn) => turn.state !== "replying")
    .slice(-EARLIER_TURNS)
    .flatMap((turn): ChatMessage[] => [
      { role: "user", content: turn.message },
      { role: "assistant", content: withAnswers(turn) },
    ]);
  const { pageId, location, nodeId } = options.selection;
  const selected =
    pageId === undefined
      ? ""
      : `\n\nWhat the person has selected, by id:\n${labelledSiteText({ pageId, ...(location === undefined ? {} : { location }), ...(nodeId === undefined ? {} : { nodeId }) })}${location === undefined ? "" : `\n${keptElsewhere(location)}`}`;
  return [
    { role: "system", content: SYSTEM_TEXT },
    ...earlier,
    { role: "user", content: `${options.message}${selected}` },
  ];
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

/** Runs one reply to `options.message` (see the top of this file). Never throws. */
export async function runReply(options: ReplyOptions): Promise<ReplyOutcome> {
  const { signal } = options;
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

  let tools: ChatTool[];
  try {
    tools = (await options.tools.listTools()).tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description ?? "",
        parameters: tool.inputSchema,
      },
    }));
  } catch {
    return failed("failed");
  }
  if (options.ask !== undefined) tools.push(ASK_TOOL_DEFINITION);
  tools.push(SUGGEST_TOOL_DEFINITION);
  const asking = createAsking();
  // Whether the window can check the reply's work (5.18), and whether changes since wait for it.
  const checks = tools.some((tool) => tool.function.name === CHECK_TOOL);
  let unchecked = false;
  /** How many of the reply's changes the last check covered: the next covers those after. */
  let checkedSteps = 0;
  let checkedHeld = 0;

  const messages = opening(options);
  let toolCalls = 0;
  for (let call = 1; ; call++) {
    if (!options.stillOpen()) return failed("no-site");
    if (signal.aborted) return done("stopped");
    if (call > REPLY_CAPS.modelCalls) return done("model-call-cap");
    // The last call's changes checked before the model writes again, its closing message too.
    if (unchecked) {
      unchecked = false;
      const checked = await callTool(options, CHECK_TOOL, "{}");
      if (!options.stillOpen()) return failed("no-site");
      if (signal.aborted) return done("stopped");
      const changed = changedBy([
        ...steps.slice(checkedSteps),
        ...held.slice(checkedHeld).map((each) => each.change),
      ]);
      checkedSteps = steps.length;
      checkedHeld = held.length;
      messages.push(...checkMessages(`site-check-${call}`, checkResult(checked.text, changed)));
    }

    // A stalled stream ends the call, as Stop does, but as `offline`. A server may have longer to
    // send its first chunk: one on the local network reads the prompt first (#2650).
    const result = await streamChatWithin(
      options.fetchFn,
      options.endpoint,
      { model: options.model, messages, tools, maxTokens: REPLY_CAPS.maxTokens, signal },
      options.onText,
      { idleMs: options.idleMs ?? IDLE_MS },
    );
    if (result.status !== "done") {
      // Cut part-way, the call may be billed all the same: counted in the background, so Stop
      // doesn't wait (#2670). The reply's own cost is its finished calls'.
      const { fetchFn, endpoint } = options;
      void countCut(result, {
        fetchFn,
        endpoint,
        addCost: async (usd) => {
          await options.addCost(usd);
          await options.counted();
        },
      });
      if (result.status === "aborted") return signal.aborted ? done("stopped") : failed("offline");
      return failed(result.error);
    }

    const cost = result.usage.costUsd;
    if (cost !== null) costUsd = (costUsd ?? 0) + cost;
    // The call is billed whatever comes of it; at the limit, the reply stops here (§5).
    const reached = cost !== null && cost > 0 ? await options.addCost(cost) : false;
    if (result.finish === "length") return done("max-tokens");
    if (result.toolCalls.length === 0) return done("end");
    if (reached) return done("limit-reached");

    messages.push({
      role: "assistant",
      content: result.text || null,
      tool_calls: result.toolCalls,
    });
    // Whether this call put a question to the person (5.16): its calls after the question were
    // chosen before the answer, so none runs; the model hears to call again.
    let answeredHere = false;
    // Suggestions alone end the reply when they come with its last words (5.17); without words,
    // the model is asked for them, so the person isn't left with buttons under an empty reply.
    const onlySuggests = result.toolCalls.every((each) => each.function.name === SUGGEST_TOOL);
    const wordless = onlySuggests && result.text.trim().length === 0;
    for (const asked of result.toolCalls) {
      if (!options.stillOpen()) return failed("no-site");
      if (signal.aborted) return done("stopped");
      if (answeredHere) {
        messages.push({ role: "tool", tool_call_id: asked.id, content: NOT_RUN });
        continue;
      }
      // What to ask next (5.17): kept for the reply's end, the latest call's. It reads and changes
      // nothing, so it isn't one of the reply's 25 calls, and comes before that cap.
      if (asked.function.name === SUGGEST_TOOL) {
        suggestions = suggestionsOf(asked.function.arguments);
        messages.push({
          role: "tool",
          tool_call_id: asked.id,
          content: wordless ? SUGGESTED_WITHOUT_WORDS : SUGGESTED,
        });
        continue;
      }
      if (toolCalls >= REPLY_CAPS.toolCalls) return done("tool-cap");
      toolCalls += 1;
      const name = asked.function.name;
      // As the panel shows it: the model's own name and id go only back to the model.
      const tool = TOOL_NAME.test(name) ? name : "unknown";
      const callId =
        asked.id.length > 0 && asked.id.length <= CALL_ID_MAX ? asked.id : `call-${toolCalls}`;
      // A question for the person (5.16): the reply waits for their answer, which goes back.
      if (name === ASK_TOOL && options.ask !== undefined) {
        const check = asking.check(asked.function.arguments);
        const content =
          check.status === "ask"
            ? await answerOf(options, options.ask, { callId, ...check.question })
            : check.text;
        if (content === "stopped") return done("stopped");
        if (content === "closed") return failed("no-site");
        messages.push({ role: "tool", tool_call_id: asked.id, content });
        answeredHere = check.status === "ask";
        continue;
      }
      options.onTool({ callId, tool, state: "running" });
      const answered = await callTool(options, name, asked.function.arguments);
      if (answered.step !== undefined) steps.push(answered.step);
      if (answered.held !== undefined) held.push(await withSnapshot(options.tools, answered.held));
      // A change's addresses: the links the reply added or changed, by host (S18).
      if (answered.step !== undefined || answered.held !== undefined) {
        linksIn(answered.input, links);
        unchecked = checks;
      }
      options.onTool({
        callId,
        tool,
        state: answered.state,
        ...(answered.step === undefined ? {} : { step: answered.step }),
      });
      messages.push({ role: "tool", tool_call_id: asked.id, content: answered.text });
    }
    // Suggestions were all the call asked for, beside its last words: the reply has ended, with no
    // model call more to say so.
    if (onlySuggests && !wordless) return done("end");
  }
}

/**
 * The person's answer to `question`, as the tool's result for the model; `stopped` if Stop came
 * first, or `closed` once the reply's site isn't the one open, as no answer can come then.
 */
function answerOf(
  options: Pick<ReplyOptions, "signal" | "stillOpen" | "openCheckMs">,
  ask: NonNullable<ReplyOptions["ask"]>,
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
