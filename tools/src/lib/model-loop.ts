// The AI-app path of trial 5.63 (#2177): a model given Webforge's tools over MCP, asked to build
// the site a brief describes, within the assistant's limits (`REPLY_CAPS`, assistant-loop.ts) or a
// higher output cap the trial records as such. It keeps the conversation in memory only, and
// returns counts and why it stopped. Imported as `@webforge/tools/lib/model-loop`.

import type { McpTool, ToolAnswer } from "@webforge/tools/lib/mcp-client";
import { z } from "zod";

/**
 * The assistant's limits for one reply (`REPLY_CAPS`, assistant-loop.ts), and the trial's time
 * limit.
 */
export type LoopCaps = {
  readonly toolCalls: number;
  readonly modelCalls: number;
  readonly maxTokens: number;
  readonly timeMs: number;
};

/** Why the loop ended, in the assistant's words where it has them. */
/** `token-limit`: a reply cut off at its `max_tokens` with no tool call, the trial's main question. */
export type LoopStop =
  | "done"
  | "token-limit"
  | "tool-cap"
  | "model-call-cap"
  | "time"
  | "model-error";

export type LoopResult = {
  readonly stop: LoopStop;
  readonly modelCalls: number;
  readonly toolCalls: number;
  /** Tool calls whose arguments weren't JSON, or that the app answered as an error. */
  readonly toolErrors: number;
};

export type LoopOptions = {
  /** The model server's base address: the recording proxy's, so each call is counted. */
  readonly base: string;
  readonly model: string;
  readonly instructions: string | undefined;
  readonly brief: string;
  readonly tools: readonly McpTool[];
  readonly callTool: (name: string, args: unknown) => Promise<ToolAnswer>;
  readonly caps: LoopCaps;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
};

const toolCallSchema = z.object({
  id: z.string(),
  // Sent back as the model wrote it: a strict server refuses a tool call without its type.
  type: z.literal("function").default("function"),
  function: z.object({ name: z.string(), arguments: z.string() }),
});

const answerSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z.array(toolCallSchema).nullish(),
        }),
      }),
    )
    .min(1),
});

/** The request asking for a whole site, after the server's own instructions. */
const ASK =
  "Build the whole website this person describes, with every page they ask for, using the " +
  "tools. Choose a template and a theme that suit them, then fill each page with their details.";

/** `answer`, or `undefined` once `ms` have passed. */
async function within<T>(answer: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), Math.max(0, ms));
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs the loop; never throws for what the model or the app does, only says why it stopped. The
 * time limit covers the model's calls and the tools': a tool that never answers ends the run.
 */
export async function runModelLoop(options: LoopOptions): Promise<LoopResult> {
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const ends = now() + options.caps.timeMs;
  const messages: unknown[] = [
    { role: "system", content: [options.instructions, ASK].filter(Boolean).join("\n\n") },
    { role: "user", content: options.brief },
  ];
  const tools = options.tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.inputSchema,
    },
  }));
  let modelCalls = 0;
  let toolCalls = 0;
  let toolErrors = 0;
  const result = (stop: LoopStop): LoopResult => ({ stop, modelCalls, toolCalls, toolErrors });

  for (;;) {
    if (modelCalls >= options.caps.modelCalls) return result("model-call-cap");
    if (now() >= ends) return result("time");
    modelCalls += 1;
    let first: z.infer<typeof answerSchema>["choices"][number];
    try {
      const answer = await send(`${options.base.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: options.model,
          messages,
          tools,
          max_tokens: options.caps.maxTokens,
          stream: false,
        }),
        signal: AbortSignal.timeout(Math.max(1, ends - now())),
      });
      if (!answer.ok) return result("model-error");
      const choice = answerSchema.parse(await answer.json()).choices[0];
      if (choice === undefined) return result("model-error");
      first = choice;
    } catch {
      return result(now() >= ends ? "time" : "model-error");
    }
    const message = first.message;
    messages.push({ role: "assistant", ...message });
    const calls = message.tool_calls ?? [];
    if (calls.length === 0)
      return result(first.finish_reason === "length" ? "token-limit" : "done");
    for (const call of calls) {
      if (toolCalls >= options.caps.toolCalls) return result("tool-cap");
      if (now() >= ends) return result("time");
      toolCalls += 1;
      let content: string;
      try {
        const answer = await within(
          options.callTool(call.function.name, JSON.parse(call.function.arguments)),
          ends - now(),
        );
        if (answer === undefined) return result("time");
        if (answer.isError) toolErrors += 1;
        content = answer.text;
      } catch (error) {
        toolErrors += 1;
        content =
          error instanceof SyntaxError ? "The arguments weren't valid JSON." : String(error);
      }
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }
  }
}
