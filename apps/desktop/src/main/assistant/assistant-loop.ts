import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { DESIGN_GUIDANCE, EXAMPLES_RULE, UNTRUSTED_SITE_TEXT } from "@webforge/commands";
import { z } from "zod";
import type {
  AssistantErrorCode,
  ConversationTurn,
  HeldChange,
  QuestionAnswer,
  ReplyLink,
  ReplyQuestion,
  ReplyStep,
  ReplyStop,
} from "../../shared/ipc/assistant.js";
import { CHECK_TOOL, changedBy, checkMessages, checkResult } from "./assistant-check.js";
import { ASK_TOOL, ASK_TOOL_DEFINITION, createAsking } from "./assistant-question.js";
import {
  SUGGEST_TOOL,
  SUGGEST_TOOL_DEFINITION,
  SUGGESTED,
  SUGGESTED_WITHOUT_WORDS,
  suggestionsOf,
} from "./assistant-suggest.js";
import { type ChatEndpoint, type ChatMessage, type ChatTool, streamChat } from "./chat-client.js";
import { labelledSiteText } from "./site-text.js";

/**
 * One reply of the assistant (6.9b, ADR 0026 §1, §5, AIA-4, AIA-8, AIA-9): model calls, each
 * streamed, and the tool calls they ask for, one at a time, through the MCP client on 4.9's tool
 * layer, until the model answers without one or a cap ends the reply. Loaded with the first reply,
 * never at start-up (#892): it brings the commands package.
 */

/** Per reply (§5): the most tool calls, model calls, and tokens one model call may write. */
export const REPLY_CAPS = { toolCalls: 25, modelCalls: 12, maxTokens: 4096 } as const;

/** How long a model call may send nothing before the reply gives up on it as `offline`. */
const IDLE_MS = 60_000;

/** How long a tool call the person's editing held up waits before it's asked once more (§6.2). */
const BUSY_RETRY_MS = 2_000;

/** How many earlier turns go with a message: enough to follow on, no more (§6). */
const EARLIER_TURNS = 10;

/** The most links one reply lists, and the longest address one may be. */
const LINKS_MAX = 50;
const HREF_MAX = 2000;

/** The result of a call made with a question in the same turn, before the person answered it. */
const NOT_RUN = JSON.stringify({
  status: "not-run",
  message:
    "This wasn't run: it was asked before the person's answer. Call it again if it's still right.",
});

/** How often a question's wait checks that the reply's site is still the one open. */
const OPEN_CHECK_MS = 1_000;

/** The longest step label the panel takes. */
const LABEL_MAX = 300;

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

/** The MCP client's calls the loop uses. */
export type ToolClient = Pick<Client, "listTools" | "callTool">;

/** What the person had selected when they sent the message. */
export type Selection = {
  readonly pageId?: string | undefined;
  readonly nodeId?: string | undefined;
};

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

/** A tool call starting (`running`), or how it came out, with the step a change made. */
export type ToolEvent = {
  readonly callId: string;
  readonly tool: string;
  readonly state: "running" | "done" | "refused" | "declined" | "busy" | "invalid" | "failed";
  readonly step?: ReplyStep;
};

/** A change a staged reply made on its draft, as it was asked, to ask again when applied. */
export type HeldCall = {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly change: HeldChange;
  /** The new element's or page's id it made on the draft, which its replay makes afresh. */
  readonly made?: string;
  /**
   * What it made, as the draft's tree had it straight after: its ids and types, to pair with
   * the replay's. Read then, as later calls of the reply may reorder or remove its children.
   */
  readonly snapshot?: unknown;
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

/** What a tool call needs: the client, and Stop for a wait before asking again. */
type CallContext = {
  readonly tools: ToolClient;
  readonly signal: AbortSignal;
  readonly busyRetryMs?: number;
  readonly staged?: boolean;
};

/** A tool's answer, as 4.9's server words it: only what the loop reads. */
const answerSchema = z.looseObject({
  status: z.string(),
  label: z.string().optional(),
  /** What a command made: the new element's or page's id. */
  id: z.string().min(1).max(200).optional(),
  entryId: z.string().min(1).max(100).optional(),
  target: z
    .strictObject({
      pageId: z.string().min(1).max(100),
      nodeId: z.string().min(1).max(100).optional(),
    })
    .optional(),
});

/** A tool call's result from the MCP client: its text, and its answer if that's one. */
const resultSchema = z.looseObject({
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
});

const STATES: readonly ToolEvent["state"][] = ["done", "refused", "declined", "busy", "invalid"];

/** The tool call's state, from its answer's status: `not-found` is an invalid call. */
const stateOf = (status: string): ToolEvent["state"] =>
  status === "not-found" ? "invalid" : (STATES.find((state) => state === status) ?? "failed");

/** A tool call's arguments: always an object, as MCP's tools take. */
const argumentsSchema = z.record(z.string(), z.unknown());

/** A web address in a string, up to where an address can't go on: linear, whatever the text. */
const ADDRESS = /https?:\/\/[^\s"'<>()]+/gi;

/** The web addresses `input`'s strings hold, by host as a browser reads it (S18). */
function linksIn(input: unknown, into: Map<string, ReplyLink>): void {
  if (typeof input === "string") {
    for (const [href] of input.matchAll(ADDRESS)) {
      if (into.size >= LINKS_MAX) return;
      if (href.length > HREF_MAX) continue;
      try {
        into.set(href, { host: new URL(href).host, href });
      } catch {
        // Not an address a browser would open.
      }
    }
  } else if (Array.isArray(input)) {
    for (const each of input) linksIn(each, into);
  } else if (typeof input === "object" && input !== null) {
    for (const each of Object.values(input)) linksIn(each, into);
  }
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
  const { pageId, nodeId } = options.selection;
  const selected =
    pageId === undefined
      ? ""
      : `\n\nWhat the person has selected, by id:\n${labelledSiteText({ pageId, ...(nodeId === undefined ? {} : { nodeId }) })}`;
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

/** Waits `ms`, or less if `signal` aborts. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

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

    // A stalled stream ends the call, as Stop does, but as `offline`.
    const idle = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const quiet = () => {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), options.idleMs ?? IDLE_MS);
    };
    quiet();
    const result = await streamChat(
      options.fetchFn,
      options.endpoint,
      {
        model: options.model,
        messages,
        tools,
        maxTokens: REPLY_CAPS.maxTokens,
        signal: AbortSignal.any([signal, idle.signal]),
        onActivity: quiet,
      },
      options.onText,
    );
    clearTimeout(timer);
    if (result.status === "aborted") return signal.aborted ? done("stopped") : failed("offline");
    if (result.status === "failed") return failed(result.error);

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

/** One tool call: its arguments read, asked once more if the person's editing held it up. */
async function callTool(
  options: CallContext,
  name: string,
  argumentText: string,
): Promise<{
  state: ToolEvent["state"];
  text: string;
  step?: ReplyStep;
  held?: HeldCall;
  input?: unknown;
  made?: string;
}> {
  let parsed: unknown;
  try {
    parsed = argumentText.trim() === "" ? {} : JSON.parse(argumentText);
  } catch {
    parsed = undefined;
  }
  const checked = argumentsSchema.safeParse(parsed);
  if (!checked.success) {
    return {
      state: "invalid",
      text: JSON.stringify({ status: "invalid", message: "The arguments must be a JSON object." }),
    };
  }
  const input = checked.data;
  const ask = async () => {
    try {
      const result = resultSchema.safeParse(
        // Not stopped part way: the window runs a command however its asker gives up, so
        // the call finishes and its change is kept in the reply's steps (#1046's review).
        await options.tools.callTool({ name, arguments: input }),
      );
      const text = result.success ? (result.data.content[0]?.text ?? "") : "";
      let answer: z.infer<typeof answerSchema> | undefined;
      try {
        const parsed = answerSchema.safeParse(JSON.parse(text));
        answer = parsed.success ? parsed.data : undefined;
      } catch {
        answer = undefined;
      }
      return { text, answer };
    } catch {
      return { text: JSON.stringify({ status: "failed", message: "The tool didn't answer." }) };
    }
  };
  let asked = await ask();
  // The person was editing: wait a moment and ask once more, then the model hears (§6.2).
  if (asked.answer?.status === "busy" && !options.signal.aborted) {
    await pause(options.busyRetryMs ?? BUSY_RETRY_MS, options.signal);
    if (!options.signal.aborted) asked = await ask();
  }
  const { answer } = asked;
  const state = answer === undefined ? "failed" : stateOf(answer.status);
  const change =
    state === "done" && answer?.label !== undefined
      ? {
          label: answer.label.slice(0, LABEL_MAX),
          ...(answer.target === undefined ? {} : { target: answer.target }),
        }
      : undefined;
  const step =
    change !== undefined && answer?.entryId !== undefined
      ? { entryId: answer.entryId, ...change }
      : undefined;
  // Staged, a change is on the draft only: held as asked, to ask again when applied (6.9e).
  const kept = options.staged === true && step === undefined && change !== undefined;
  return {
    state,
    text: asked.text,
    input,
    ...(step === undefined ? {} : { step }),
    ...(kept
      ? { held: { name, input, change, ...(answer?.id === undefined ? {} : { made: answer.id }) } }
      : {}),
    ...(answer?.id === undefined ? {} : { made: answer.id }),
  };
}

/**
 * Applies a reply's held changes (6.9e): each asked again, in order, of the site itself, so it's
 * planned against the site as it is now and becomes the undo step it would have been, asking the
 * person where it would. One the site no longer allows, or any after its site closed, is refused.
 */
export async function applyHeld(
  tools: ToolClient,
  calls: readonly HeldCall[],
  stillOpen: () => boolean,
): Promise<{ readonly steps: ReplyStep[]; readonly refused: HeldChange[] }> {
  const steps: ReplyStep[] = [];
  const refused: HeldChange[] = [];
  const context = { tools, signal: new AbortController().signal };
  /**
   * The ids the draft made, each to the one its replay made on the site: a new element or page
   * gets a new id each time it's made, so later calls naming the draft's are given the site's
   * (#1059's review). Its children's too, read from both trees.
   */
  const ids = new Map<string, string>();
  for (const call of calls) {
    const input = withIds(call.input, ids);
    const answered = stillOpen()
      ? await callTool(context, call.name, JSON.stringify(input))
      : undefined;
    if (answered?.step === undefined) {
      refused.push(call.change);
      continue;
    }
    steps.push(answered.step);
    if (call.made !== undefined && answered.made !== undefined) {
      ids.set(call.made, answered.made);
      await pairTrees(tools, call, answered.made, ids);
    }
  }
  return { steps, refused };
}

/** `input` with each string that's a draft's id as the site's: exact values, however deep. */
function withIds(input: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof input === "string") return ids.get(input) ?? input;
  if (Array.isArray(input)) return input.map((each) => withIds(each, ids));
  if (typeof input === "object" && input !== null) {
    return Object.fromEntries(
      Object.entries(input).map(([key, each]) => [key, withIds(each, ids)]),
    );
  }
  return input;
}

/** The page tree of page `pageId` through `tools`, or none. */
async function treeOf(tools: ToolClient, pageId: string): Promise<unknown> {
  try {
    const result = resultSchema.safeParse(
      await tools.callTool({
        name: "pageTree",
        arguments: { location: { kind: "page", pageId } },
      }),
    );
    const text = result.success ? (result.data.content[0]?.text ?? "") : "";
    const answer = z
      .looseObject({ status: z.literal("done"), data: z.unknown() })
      .safeParse(JSON.parse(text));
    return answer.success ? answer.data.data : undefined;
  } catch {
    return undefined;
  }
}

/** The object in `tree` whose `id` is `id`, however deep. */
function nodeOf(tree: unknown, id: string): unknown {
  if (Array.isArray(tree)) {
    for (const each of tree) {
      const found = nodeOf(each, id);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (typeof tree !== "object" || tree === null) return undefined;
  if ("id" in tree && tree.id === id) return tree;
  return nodeOf(Object.values(tree), id);
}

/** Pairs each id in the draft's `draft` with the site's in `site`, the same shape in step. */
function pairIds(draft: unknown, site: unknown, ids: Map<string, string>): void {
  if (Array.isArray(draft) && Array.isArray(site)) {
    for (const [index, each] of draft.entries()) pairIds(each, site[index], ids);
    return;
  }
  if (typeof draft !== "object" || draft === null || typeof site !== "object" || site === null) {
    return;
  }
  const theirs = new Map(Object.entries(site));
  // Not the same kind of element: they aren't each other's, and neither are their children.
  const type = Object.entries(draft).find(([key]) => key === "type")?.[1];
  if (type !== undefined && type !== theirs.get("type")) return;
  for (const [key, value] of Object.entries(draft)) {
    const other = theirs.get(key);
    if (key === "id" && typeof value === "string" && typeof other === "string") {
      if (!ids.has(value)) ids.set(value, other);
    } else {
      pairIds(value, other, ids);
    }
  }
}

/**
 * `call` with what it made as the draft has it now, straight after it (#1059's review): a new
 * page's tree, or a new element's subtree, read through the reply's stage.
 */
async function withSnapshot(draft: ToolClient, call: HeldCall): Promise<HeldCall> {
  const page = call.change.target?.pageId;
  if (call.made === undefined || page === undefined) return call;
  const tree = await treeOf(draft, page);
  const snapshot = call.made === page ? tree : nodeOf(tree, call.made);
  return snapshot === undefined ? call : { ...call, snapshot };
}

/**
 * Pairs the ids within what `call` made on the draft, as its snapshot has them, and what its
 * replay made on the site (`made`): a new page's elements, or a new element's children. The
 * same command made both, so they're the same shape, unless a type differs.
 */
async function pairTrees(
  site: ToolClient,
  call: HeldCall,
  made: string,
  ids: Map<string, string>,
): Promise<void> {
  const draftPage = call.change.target?.pageId;
  if (draftPage === undefined || call.snapshot === undefined) return;
  const siteTree = await treeOf(site, ids.get(draftPage) ?? draftPage);
  pairIds(call.snapshot, call.made === draftPage ? siteTree : nodeOf(siteTree, made), ids);
}
