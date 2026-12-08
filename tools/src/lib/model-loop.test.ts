import { describe, expect, it, vi } from "vitest";
import { type LoopCaps, type LoopOptions, runModelLoop } from "./model-loop.js";

const CAPS: LoopCaps = { toolCalls: 25, modelCalls: 12, maxTokens: 4096, timeMs: 600_000 };

const message = (calls: readonly { name: string; args: string }[], finish = "stop") => ({
  choices: [
    {
      finish_reason: finish,
      message: {
        content: null,
        tool_calls: calls.map((call, index) => ({
          id: `call-${index}`,
          function: { name: call.name, arguments: call.args },
        })),
      },
    },
  ],
});

/** A model that answers with each of `answers` in turn, and records what it was sent. */
function fakeModel(answers: readonly unknown[], sent: unknown[] = []): typeof fetch {
  let next = 0;
  return (async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    const answer = answers[next++];
    if (answer instanceof Error) throw answer;
    if (answer === 500) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify(answer), { status: 200 });
  }) as typeof fetch;
}

const options = (overrides: Partial<LoopOptions>): LoopOptions => ({
  base: "http://127.0.0.1:11500/v1/",
  model: "qwen3-8b",
  instructions: "Use the tools.",
  brief: "A café called The Little Kettle.",
  tools: [{ name: "plan", description: "Runs commands", inputSchema: { type: "object" } }],
  callTool: async () => ({ text: "ok", isError: false }),
  caps: CAPS,
  ...overrides,
});

describe("runModelLoop", () => {
  it("calls the tools the model asks for, then stops when it answers without one", async () => {
    const sent: unknown[] = [];
    const called: unknown[] = [];
    const result = await runModelLoop(
      options({
        fetch: fakeModel([message([{ name: "plan", args: '{"a":1}' }]), message([])], sent),
        callTool: async (name, args) => {
          called.push([name, args]);
          return { text: "done", isError: false };
        },
      }),
    );
    expect(result).toEqual({ stop: "done", modelCalls: 2, toolCalls: 1, toolErrors: 0 });
    expect(called).toEqual([["plan", { a: 1 }]]);
    expect(sent[0]).toMatchObject({
      model: "qwen3-8b",
      max_tokens: 4096,
      stream: false,
      tools: [{ type: "function", function: { name: "plan", description: "Runs commands" } }],
    });
    expect(sent[1]).toMatchObject({
      messages: [
        { role: "system" },
        { role: "user" },
        {
          role: "assistant",
          tool_calls: [{ id: "call-0", type: "function", function: { name: "plan" } }],
        },
        { role: "tool", tool_call_id: "call-0", content: "done" },
      ],
    });
  });

  it("counts arguments that aren't JSON and tools that answer an error", async () => {
    const result = await runModelLoop(
      options({
        fetch: fakeModel([
          message([
            { name: "plan", args: "{not json" },
            { name: "plan", args: "{}" },
          ]),
          message([]),
        ]),
        callTool: async () => ({ text: "refused", isError: true }),
      }),
    );
    expect(result).toEqual({ stop: "done", modelCalls: 2, toolCalls: 2, toolErrors: 2 });
  });

  it("stops at the tool-call cap and the model-call cap", async () => {
    const many = message(Array.from({ length: 3 }, () => ({ name: "plan", args: "{}" })));
    expect(
      await runModelLoop(
        options({ caps: { ...CAPS, toolCalls: 2 }, fetch: fakeModel([many, many]) }),
      ),
    ).toMatchObject({ stop: "tool-cap", toolCalls: 2 });
    const one = message([{ name: "plan", args: "{}" }]);
    expect(
      await runModelLoop(
        options({ caps: { ...CAPS, modelCalls: 2 }, fetch: fakeModel([one, one, one]) }),
      ),
    ).toMatchObject({ stop: "model-call-cap", modelCalls: 2 });
  });

  it("stops at its time limit", async () => {
    let clock = 0;
    const result = await runModelLoop(
      options({
        now: () => clock,
        fetch: fakeModel([message([{ name: "plan", args: "{}" }]), message([])]),
        callTool: async () => {
          clock = 700_000;
          return { text: "ok", isError: false };
        },
      }),
    );
    expect(result).toMatchObject({ stop: "time", modelCalls: 1, toolCalls: 1 });
  });

  it("says the model failed when its server answers an error, or nothing usable", async () => {
    expect(await runModelLoop(options({ fetch: fakeModel([500]) }))).toMatchObject({
      stop: "model-error",
    });
    expect(await runModelLoop(options({ fetch: fakeModel([{ choices: [] }]) }))).toMatchObject({
      stop: "model-error",
    });
    expect(
      await runModelLoop(options({ fetch: fakeModel([new Error("connection refused")]) })),
    ).toMatchObject({ stop: "model-error", modelCalls: 1 });
  });
});

describe("runModelLoop: the trial's questions", () => {
  it("says a reply cut off at its max_tokens with no tool call ended at the token limit", async () => {
    const result = await runModelLoop(options({ fetch: fakeModel([message([], "length")]) }));
    expect(result).toMatchObject({ stop: "token-limit", modelCalls: 1, toolCalls: 0 });
  });

  it("keeps a tool call's type as the model wrote it", async () => {
    const sent: unknown[] = [];
    const typed = {
      choices: [
        {
          message: {
            tool_calls: [
              { id: "t", type: "function", function: { name: "plan", arguments: "{}" } },
            ],
          },
        },
      ],
    };
    await runModelLoop(options({ fetch: fakeModel([typed, message([])], sent) }));
    expect(sent[1]).toMatchObject({
      messages: [{}, {}, { tool_calls: [{ id: "t", type: "function" }] }, { role: "tool" }],
    });
  });

  it("ends at the time limit while a tool call hasn't answered", async () => {
    vi.useFakeTimers();
    try {
      const running = runModelLoop(
        options({
          caps: { ...CAPS, timeMs: 1000 },
          fetch: fakeModel([message([{ name: "plan", args: "{}" }])]),
          callTool: () => new Promise(() => undefined),
        }),
      );
      await vi.advanceTimersByTimeAsync(1001);
      expect(await running).toMatchObject({ stop: "time", modelCalls: 1, toolCalls: 1 });
    } finally {
      vi.useRealTimers();
    }
  });
});
