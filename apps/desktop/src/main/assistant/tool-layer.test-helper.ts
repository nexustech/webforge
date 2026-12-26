import { vi } from "vitest";
import type { ToolClient } from "./assistant-calls.js";
import type { ReplyRequest } from "./reply-rules.js";

/** A reply's request with nothing in it but `more`, and callbacks that do nothing. */
export const replyRequest = (
  tools: ToolClient,
  more: Partial<ReplyRequest> = {},
): ReplyRequest => ({
  tools,
  earlier: [],
  message: "Hello",
  selection: {},
  signal: new AbortController().signal,
  stillOpen: () => true,
  addCost: async () => false,
  counted: async () => undefined,
  onText: () => undefined,
  onTool: () => undefined,
  ...more,
});

/** The tool layer: its answers by tool name, each a function of the arguments. */
export function toolLayer(answers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const called: { name: string; args: unknown }[] = [];
  const client: ToolClient = {
    listTools: vi.fn(async () => ({
      tools: Object.keys(answers).map((name) => ({
        name,
        description: `${name}'s description`,
        inputSchema: { type: "object" as const },
      })),
    })),
    callTool: vi.fn(async ({ name, arguments: args }, _schema, requestOptions) => {
      called.push({ name, args });
      const answer = (await answers[name]?.(args ?? {})) ?? {
        status: "invalid",
        message: "No tool",
      };
      // As the SDK's client does: its caller giving up rejects the call, whatever the server did.
      if (requestOptions?.signal?.aborted === true) throw new Error("Request aborted");
      return { content: [{ type: "text", text: JSON.stringify(answer) }] };
    }) as unknown as ToolClient["callTool"],
  };
  return { client, called };
}
