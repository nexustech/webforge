import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { z } from "zod";
import { CODE_TOOLS } from "../../shared/ipc/ai.js";
import type { HeldChange, ReplyLink, ReplyStep } from "../../shared/ipc/assistant.js";
import { pause } from "../pause.js";

/**
 * One tool call of the assistant's (6.9b, #2004): its arguments read, asked of 4.9's tool layer
 * through the MCP client, asked once more if the person's editing held it up, and its answer read
 * into a step, a held change (6.9e) or neither. The links a change's input holds are read here too.
 */

/** How long a tool call the person's editing held up waits before it's asked once more (§6.2). */
const BUSY_RETRY_MS = 2_000;

/**
 * How long the MCP client waits for a tool: the longest a timer takes, for its own minute would end
 * a change the person is still being asked about, and a component's check comes out of the same
 * minute (#2169). The window's bridge has the limits (`ai-ipc.ts`), and Stop closes a question.
 */
const TOOL_WAIT_MS = 2 ** 31 - 1;

/** The longest step label the panel takes. */
const LABEL_MAX = 300;

/** The MCP client's calls the assistant makes. */
export type ToolClient = Pick<Client, "listTools" | "callTool">;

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

/** The text of a tool call's result from the MCP client, or "" if it has none. */
export function textOf(result: unknown): string {
  const parsed = resultSchema.safeParse(result);
  return parsed.success ? (parsed.data.content[0]?.text ?? "") : "";
}

const STATES: readonly ToolEvent["state"][] = ["done", "refused", "declined", "busy", "invalid"];

/** The tool call's state, from its answer's status: `not-found` is an invalid call. */
const stateOf = (status: string): ToolEvent["state"] =>
  status === "not-found" ? "invalid" : (STATES.find((state) => state === status) ?? "failed");

/** A tool call's arguments: always an object, as MCP's tools take. */
const argumentsSchema = z.record(z.string(), z.unknown());

/** One tool call: its arguments read, asked once more if the person's editing held it up. */
export async function callTool(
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
      // Not stopped part way: the window runs a command however its asker gives up, so the call
      // finishes and its change is kept in the reply's steps (#1046's review).
      const text = textOf(
        await options.tools.callTool({ name, arguments: input }, undefined, {
          timeout: TOOL_WAIT_MS,
        }),
      );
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
  if (asked.answer?.status === "busy") {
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
          // Its code waits for the person to keep it, which the panel says (#2169).
          ...(CODE_TOOLS.includes(name) && answer.id !== undefined ? { component: answer.id } : {}),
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

/** The most links one reply lists, and the longest address one may be. */
const LINKS_MAX = 50;
const HREF_MAX = 2000;

/** A web address in a string, up to where an address can't go on: linear, whatever the text. */
const ADDRESS = /https?:\/\/[^\s"'<>()]+/gi;

/** What every SVG drawing in a component's code names itself by (#2169): a name, never opened. */
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** The web addresses `input`'s strings hold, by host as a browser reads it (S18). */
export function linksIn(input: unknown, into: Map<string, ReplyLink>): void {
  if (typeof input === "string") {
    for (const [href] of input.matchAll(ADDRESS)) {
      if (into.size >= LINKS_MAX) return;
      if (href.length > HREF_MAX || href === SVG_NAMESPACE) continue;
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
