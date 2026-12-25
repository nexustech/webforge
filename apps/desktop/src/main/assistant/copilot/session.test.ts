import { describe, expect, it, vi } from "vitest";
import type { RunFolder } from "./run-folder.js";
import type { RuntimeHold } from "./runtime.js";
import { openSession, type SessionAsk, sessionOptions } from "./session.js";

// The options' own decisions; what the runtime makes of them is `copilot-guard.test.ts`'s.

const FOLDER: RunFolder = {
  path: "run",
  home: "run/home",
  user: "run/user",
  cache: "run/cache",
  temp: "run/temp",
  work: "run/work",
};
const tool = (name: string) =>
  ({
    type: "function",
    function: { name, description: `${name}'s description`, parameters: { type: "object" } },
  }) as const;

const optionsFor = (ask: Partial<SessionAsk> = {}) =>
  sessionOptions(FOLDER, {
    model: "model-a",
    system: "Our text.",
    message: "Our message.",
    tools: [tool("outline"), tool("suggestNext")],
    call: async () => ({ text: "done", failed: false }),
    token: async () => ({ status: "ok", token: "made-up", secondsLeft: 7_200 }),
    onEvent: () => undefined,
    ...ask,
  });

describe("a session with Copilot's runtime (6.37c)", () => {
  it("allows a call to a tool of ours, and refuses everything else", () => {
    const { onRequest } = optionsFor().permissions;
    const asked = (request: object) => onRequest(request as Parameters<typeof onRequest>[0]).kind;
    expect(asked({ kind: "custom-tool", toolName: "outline" })).toBe("approve-once");
    expect(asked({ kind: "custom-tool", toolName: "madeUp" })).toBe("reject");
    for (const kind of ["shell", "write", "read", "mcp", "url", "memory", "hook"]) {
      expect(asked({ kind, toolName: "outline" }), kind).toBe("reject");
    }
  });

  it("offers our tools by name, and none to a draft", () => {
    expect(optionsFor().tools.availableTools).toEqual(["custom:outline", "custom:suggestNext"]);
    expect(optionsFor({ tools: [] }).tools).toEqual({ availableTools: [], definitions: [] });
  });

  it("ends the turn with the ending tool alone, and says when a call failed", async () => {
    const call = vi.fn<SessionAsk["call"]>(async ({ name }) => ({
      text: `${name}'s answer`,
      failed: name === "suggestNext",
    }));
    const [outline, suggest] = optionsFor({ endingTool: "suggestNext", call }).tools.definitions;
    expect(outline).not.toHaveProperty("isTerminal");
    expect(suggest).toMatchObject({ isTerminal: true });
    expect(await outline?.handler({ a: 1 }, { toolCallId: "1" })).toEqual({
      textResultForLlm: "outline's answer",
      resultType: "success",
      skipLargeOutputProcessing: true,
    });
    expect(call).toHaveBeenCalledWith({ id: "1", name: "outline", input: { a: 1 } });
    expect(await suggest?.handler({}, { toolCallId: "2" })).toMatchObject({
      resultType: "failure",
    });
  });

  it("is given up when the runtime says nothing, even to its closing", async () => {
    vi.useFakeTimers();
    const never = () => new Promise<never>(() => undefined);
    const session = {
      rpc: { tools: { initializeAndValidate: never, getCurrentMetadata: never } },
      disconnect: vi.fn(never),
    };
    const held = { client: { createSession: async () => session } } as unknown as RuntimeHold;
    const opened = openSession(held, optionsFor(), []);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(await opened).toBe("not-ours");
    expect(session.disconnect).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("isn't waited for over half a minute, and one that opens after all is closed", async () => {
    vi.useFakeTimers();
    const session = { disconnect: vi.fn(async () => undefined) };
    const { promise: opening, resolve } = Promise.withResolvers<typeof session>();
    const held = { client: { createSession: () => opening } } as unknown as RuntimeHold;
    const opened = expect(openSession(held, optionsFor(), [])).rejects.toThrow("Out of time");
    await vi.advanceTimersByTimeAsync(30_000);
    await opened;
    resolve(session);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.disconnect).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("gives a token as it's asked for one, and none where there's none", async () => {
    expect(await optionsFor().github.tokenProvider()).toEqual({
      kind: "token",
      accessToken: "made-up",
      expiresIn: 7_200,
    });
    for (const status of ["consent-needed", "not-signed-in", "offline"] as const) {
      const none = optionsFor({ token: async () => ({ status }) });
      expect(await none.github.tokenProvider()).toEqual({ kind: "cancelled" });
    }
  });
});
