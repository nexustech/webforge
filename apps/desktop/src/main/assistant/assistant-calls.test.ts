import { getEventListeners } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it, vi } from "vitest";
import { callTool, type ToolClient } from "./assistant-calls.js";

const BUSY = { status: "busy", message: "The person is editing." };
const DONE = { status: "done", label: "Edited text" };

/** A tool's result, as 4.9's server words it. */
const resultOf = (answer: unknown) => ({
  content: [{ type: "text", text: JSON.stringify(answer) }],
});

/** A tool layer that answers busy, then done; `whenAsked` runs as it's first asked. */
function busyThenDone(whenAsked: () => void = () => undefined) {
  const callTool = vi.fn(async () => resultOf(DONE));
  callTool.mockImplementationOnce(async () => {
    whenAsked();
    return resultOf(BUSY);
  });
  // As the loop's tests fake it: the SDK's result type is wider than these answers need.
  const tools: ToolClient = {
    callTool: callTool as unknown as ToolClient["callTool"],
    listTools: vi.fn(async () => ({ tools: [] })),
  };
  return { tools, callTool };
}

it("waits for a change the person takes minutes to answer (#2169)", async () => {
  const info = { name: "test", version: "1.0.0" };
  const server = new Server(info, { capabilities: { tools: {} } });
  let answer = () => {};
  server.setRequestHandler(
    CallToolRequestSchema,
    () => new Promise((resolve) => (answer = () => resolve(resultOf(DONE)))),
  );
  const client = new Client(info);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  vi.useFakeTimers();
  try {
    const { signal } = new AbortController();
    const calling = callTool({ tools: client, signal }, "changeComponent", "{}");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    answer();
    expect((await calling).state).toBe("done");
  } finally {
    vi.useRealTimers();
    await client.close();
  }
});

const ARGS = JSON.stringify({ nodeId: "hero" });

describe("a tool call the person's editing held up (§6.2, #2557)", () => {
  it("asks once more after a pause, leaving no listener on the reply's Stop", async () => {
    const stop = new AbortController();
    const { tools, callTool: asked } = busyThenDone();
    const result = await callTool({ tools, signal: stop.signal, busyRetryMs: 1 }, "editText", ARGS);

    expect(result.state).toBe("done");
    expect(asked).toHaveBeenCalledTimes(2);
    expect(getEventListeners(stop.signal, "abort")).toHaveLength(0);
  });

  it("ends its pause when the reply is stopped, asking no more", async () => {
    const stop = new AbortController();
    const { tools, callTool: asked } = busyThenDone();
    const calling = callTool({ tools, signal: stop.signal, busyRetryMs: 60_000 }, "editText", ARGS);
    await vi.waitFor(() => expect(getEventListeners(stop.signal, "abort")).toHaveLength(1));
    stop.abort();
    const result = await calling;

    expect(result.state).toBe("busy");
    expect(asked).toHaveBeenCalledOnce();
    expect(getEventListeners(stop.signal, "abort")).toHaveLength(0);
  });

  it("doesn't pause when the reply was stopped while the tool answered", async () => {
    const stop = new AbortController();
    const { tools, callTool: asked } = busyThenDone(() => stop.abort());
    const result = await callTool(
      { tools, signal: stop.signal, busyRetryMs: 60_000 },
      "editText",
      ARGS,
    );

    expect(result.state).toBe("busy");
    expect(asked).toHaveBeenCalledOnce();
    expect(getEventListeners(stop.signal, "abort")).toHaveLength(0);
  });
});
