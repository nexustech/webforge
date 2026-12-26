import { hostname, userInfo } from "node:os";
import { join } from "node:path";
import type { CreateSessionOptions, SessionEvent } from "@microsoft/copilot-sdk";
import { listenOnUsablePort } from "@webforge/publish/ports";
import {
  MODEL_REPLY,
  type ModelAnswer,
  type ModelServer,
  STAND_IN_MODEL,
  startModelServer,
} from "@webforge/test-utils/model-server";
import { scaledTestTimeout, tempDirForFile } from "@webforge/test-utils/vitest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { assistantClient } from "../../ai-apps/assistant-client.test-helper.js";
import type { ChatTool } from "../chat-client.js";
import { draftOpening } from "../drafts.js";
import { openingOf, startReply } from "../reply-rules.js";
import { replyRequest } from "../tool-layer.test-helper.js";
import type { CopilotUse } from "./begin.js";
import { copilotReply } from "./copilot-reply.js";
import { fakeModel } from "./fake-model.test-helper.js";
import { fakeRuntime } from "./fake-runtime.test-helper.js";
import { type CopilotRuntime, createCopilotRuntime, type RuntimeHold } from "./runtime.js";
import { runtimePath } from "./runtime-path.js";
import { openSession, type SessionAsk, type SessionCall, sessionOptions } from "./session.js";
import { madeUpTokens } from "./token-source.test-helper.js";

/**
 * The guard on what Copilot's runtime sends (6.37c, ADR 0030, the fourth layer of `session.ts`):
 * the real pinned runtime, with the assistant's own session options, against a stand-in model on
 * this computer, with nobody signed in. Each reads the whole request. An update of the SDK that
 * adds a tool, a line of text or a field fails here, and is read before it's taken.
 */

/** In the path of the run's folder: it's in the request if any path of ours is. */
const PLANTED = "PLANTED-FOLDER";
const tempDir = tempDirForFile("webforge-copilot-guard-");
const userData = join(tempDir, PLANTED);
const MESSAGE = "Make the header blue.";

let runtime: CopilotRuntime;
let held: RuntimeHold;
/** A reply's tools and texts, as the assistant's own rules give them. */
let reply: Pick<SessionAsk, "system" | "message" | "tools">;
let server: ModelServer | undefined;

beforeAll(async () => {
  runtime = createCopilotRuntime({ userData, path: runtimePath, swept: async () => undefined });
  const hold = await runtime.hold();
  if (hold.status !== "held") throw new Error("The runtime didn't start");
  held = hold;

  const { client } = await assistantClient(async () => ({ status: "done", data: {} }));
  const request = replyRequest(client, { message: MESSAGE, ask: vi.fn() });
  const started = await startReply(request);
  if (started.status !== "started") throw new Error("The reply didn't start");
  const { system, message } = openingOf(request);
  reply = { system, message, tools: started.run.tools };
}, scaledTestTimeout(60_000));

afterEach(async () => {
  await server?.close();
  server = undefined;
});
afterAll(async () => {
  await runtime.stop();
});

/**
 * The assistant's own options, with only where the model is replaced: the stand-in for GitHub's
 * service and the token it takes.
 */
const atStandIn = (
  options: CreateSessionOptions,
  baseUrl: string,
  wireApi: "completions" | "responses" = "completions",
): CreateSessionOptions => ({
  ...options,
  model: `standin/${STAND_IN_MODEL}`,
  inference: {
    providers: [{ name: "standin", type: "openai", wireApi, baseUrl, apiKey: "made-up-key" }],
    models: [{ id: STAND_IN_MODEL, provider: "standin" }],
  },
  github: { telemetryEnabled: false, capi: { enabled: false } },
});

const bodySchema = z.record(z.string(), z.unknown()).and(
  z.object({
    messages: z.array(z.record(z.string(), z.unknown())),
    tools: z
      .array(
        z.object({
          function: z.object({
            name: z.string(),
            description: z.string(),
            parameters: z.unknown(),
          }),
        }),
      )
      .optional(),
  }),
);

/** Sends `ask`'s message with the stand-in answering `answers`: what it was sent, and the events. */
async function sent(
  ask: Pick<SessionAsk, "system" | "message" | "tools">,
  answers: readonly ModelAnswer[] = [],
  change: (options: CreateSessionOptions) => CreateSessionOptions = (options) => options,
) {
  server = await startModelServer({ listen: listenOnUsablePort, answers });
  const events: SessionEvent[] = [];
  const calls: SessionCall[] = [];
  const options = sessionOptions(held.folder, {
    ...ask,
    model: "any",
    call: async (call) => {
      calls.push(call);
      return LONG;
    },
    token: async () => ({ status: "not-signed-in" }),
    onEvent: (event) => events.push(event),
  });
  const session = await openSession(held, change(atStandIn(options, server.baseUrl)), ask.tools);
  if (session === "not-ours") return { status: session, requests: server.requests } as const;
  const last = await session.sendAndWait({ prompt: ask.message }, scaledTestTimeout(30_000));
  await session.disconnect();
  const requests = server.requests.map(({ headers, body }) => ({
    headers,
    body: bodySchema.parse(body),
  }));
  return { status: "sent", requests, events, calls, said: last?.data.content } as const;
}

/** Longer than the runtime sends on whole, unless it's told to. */
const LONG = "A long result. ".repeat(10_000);

const named = (tools: readonly ChatTool[]) =>
  tools.map(({ function: { name, description } }) => ({ name, description }));

/** What of the request isn't our own text or tools: its headers, and its body's other fields. */
const theRest = ({ headers, body }: { headers: unknown; body: Record<string, unknown> }) => {
  const { messages: _messages, tools: _tools, ...fields } = body;
  return JSON.stringify([headers, fields]);
};

describe("what Copilot's runtime sends (6.37c)", () => {
  it(
    "is a reply's own text and tools alone, and each result whole",
    async () => {
      const got = await sent(reply, [{ calls: [{ name: "outline" }] }]);
      if (got.status !== "sent") throw new Error("Not sent");

      expect(got.calls).toEqual([{ id: "call-1-0", name: "outline", input: {} }]);
      expect(got.said).toBe(MODEL_REPLY);
      const opening = [
        { role: "system", content: reply.system },
        { role: "user", content: MESSAGE },
      ];
      expect(got.requests.map(({ body }) => body.messages)).toEqual([
        opening,
        [
          ...opening,
          expect.objectContaining({ role: "assistant" }),
          { role: "tool", tool_call_id: "call-1-0", content: LONG },
        ],
      ]);
      for (const { body } of got.requests) {
        const offered = (body.tools ?? []).map((tool) => tool.function);
        expect(offered.map(({ name, description }) => ({ name, description }))).toEqual(
          named(reply.tools),
        );
        // It rewrites some of our schemas: what it makes of them is read again as it changes. Kept
        // as `.txt`, as Biome would lay a `.json` file out its own way.
        const schemas = Object.fromEntries(offered.map((tool) => [tool.name, tool.parameters]));
        await expect(`${JSON.stringify(schemas, null, 2)}\n`).toMatchFileSnapshot(
          "copilot-guard.schemas.txt",
        );
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "is a draft's own two texts, with no tools",
    async () => {
      const { system, message } = draftOpening({
        kind: "rewrite",
        how: "shorter",
        text: "We bake every day.",
      });
      const got = await sent({ system, message, tools: [] });
      if (got.status !== "sent") throw new Error("Not sent");

      expect(got.requests).toHaveLength(1);
      expect(got.requests[0]?.body.messages).toEqual([
        { role: "system", content: system },
        { role: "user", content: message },
      ]);
      expect(got.requests[0]?.body.tools ?? []).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "names no folder, person or computer, in the body or the headers",
    async () => {
      const got = await sent(reply, [{ calls: [{ name: "outline" }] }]);
      if (got.status !== "sent") throw new Error("Not sent");
      for (const { headers, body } of got.requests) {
        expect(Object.keys(body).sort()).toEqual(FIELDS);
        expect(Object.keys(headers).filter((name) => !HEADERS.includes(name))).toEqual([]);
        // The tools and texts are ours exactly, by the first test: the rest is searched.
        const rest = theRest({ headers, body }).toLowerCase();
        for (const name of [PLANTED, userInfo().username, hostname()]) {
          expect(rest).not.toContain(name.toLowerCase());
        }
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "is nothing when a tool of its own is let in",
    async () => {
      const got = await sent(reply, [], (options) => ({
        ...options,
        tools: { ...options.tools, availableTools: ["custom:*", "builtin:*"] },
      }));
      expect(got).toEqual({ status: "not-ours", requests: [] });
    },
    scaledTestTimeout(60_000),
  );
});

/** What the engine reads of a session's events: the stand-in runtime must say the same. */
const heard = (events: readonly SessionEvent[]) =>
  events.flatMap((event): unknown[] => {
    switch (event.type) {
      case "system.message":
        return [[event.type, event.data.content]];
      case "assistant.usage":
        return [[event.type, event.data.finishReason]];
      case "assistant.message":
        return [
          [
            event.type,
            event.data.content,
            event.data.toolRequests?.map(({ toolCallId, name, arguments: input }) => [
              ...[toolCallId, name, input],
            ]),
          ],
        ];
      case "tool.execution_start":
        return [[event.type, event.data.toolCallId, event.data.toolName]];
      case "assistant.turn_start":
        return [event.type];
      default:
        return [];
    }
  });

/** Each call's end, in any order: those of one model call end as they're answered. */
const callsEnded = (events: readonly SessionEvent[]) =>
  events
    .flatMap((event) =>
      event.type === "tool.execution_complete"
        ? [`${event.data.toolCallId} ${event.data.success}`]
        : [],
    )
    .sort();

describe("the assistant's engine on Copilot's own runtime (6.37c)", () => {
  /** What the model says, for the engine and both runtimes. */
  const SCRIPT = [
    { text: "Looking. ", calls: [{ name: "outline" }, { name: "madeUp" }, { name: "pageTree" }] },
    { text: "All done." },
  ] as const;

  /** The runtime itself, with only where the model is replaced. */
  const engineAt = (...at: [baseUrl: string, wireApi?: "responses"]): CopilotUse => ({
    hold: async () => ({
      ...{ status: "held", folder: held.folder, release: () => undefined },
      client: {
        createSession: (options: CreateSessionOptions) =>
          held.client.createSession(atStandIn(options, ...at)),
      } as unknown as RuntimeHold["client"],
    }),
    tokens: madeUpTokens,
  });

  it(
    "takes an answer that comes in several messages for one, as over HTTP",
    async () => {
      const question = { topic: "Colour", question: "Which colour?", answers: ["Blue", "Red"] };
      server = await startModelServer({
        listen: listenOnUsablePort,
        items: [
          [
            { thought: "What colour?" },
            { text: "One thing. " },
            { call: "askPerson", input: question },
            { thought: "And the pages." },
            { text: "Then the pages. " },
            { call: "outline" },
          ],
          [{ text: "Blue. " }, { call: "suggestNext", input: { suggestions: ["Add a photo"] } }],
        ],
      });
      const { baseUrl, requests } = server;
      const asked: string[] = [];
      const { client } = await assistantClient(async (request) => {
        asked.push(request.name);
        return { status: "done", data: {} };
      });
      const said: string[] = [];
      const ask = vi.fn(async () => {
        // Long enough for the runtime to have started every call.
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { answer: "Blue" };
      });
      const outcome = await copilotReply(
        engineAt(baseUrl, "responses"),
        "any",
        replyRequest(client, { message: MESSAGE, ask, onText: (delta) => said.push(delta) }),
      );
      expect(outcome).toMatchObject({ status: "done", stop: "end" });
      expect(said.join("")).toBe("One thing. Then the pages. Blue. ");
      expect(ask).toHaveBeenCalledTimes(1);
      expect(asked).toEqual([]);
      expect(requests).toHaveLength(2);
      expect(JSON.stringify(requests[1]?.body)).toContain("not-run");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "runs a reply from its first word to its end",
    async () => {
      server = await startModelServer({ listen: listenOnUsablePort, answers: SCRIPT });
      const { baseUrl, requests } = server;
      const asked: string[] = [];
      const { client } = await assistantClient(async (request) => {
        asked.push(request.name);
        return { status: "done", data: {} };
      });
      const said: string[] = [];
      const states: string[] = [];
      const outcome = await copilotReply(
        engineAt(baseUrl),
        "any",
        replyRequest(client, {
          message: MESSAGE,
          onText: (delta) => said.push(delta),
          onTool: ({ tool, state }) => states.push(`${tool} ${state}`),
        }),
      );
      expect(outcome).toMatchObject({ status: "done", stop: "end", costUsd: null });
      expect(said.join("")).toBe("Looking. All done.");
      expect(asked).toEqual(["outline"]);
      // In the order asked, whatever order the runtime started them in.
      expect(states.filter((state) => state.endsWith("running"))).toEqual([
        ...["outline running", "madeUp running", "pageTree running"],
      ]);
      expect(requests).toHaveLength(2);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "hears from the stand-in runtime what the real one says",
    async () => {
      const real = await sent(reply, SCRIPT);
      if (real.status !== "sent") throw new Error("Not sent");

      const model = await fakeModel((call) => SCRIPT[call - 1] ?? {});
      const program = fakeRuntime(join(tempDir, "program"), { model: model.address });
      const fake = createCopilotRuntime({
        ...{
          userData: join(tempDir, "user-data"),
          path: program.path,
          swept: async () => undefined,
        },
      });
      try {
        const hold = await fake.hold();
        if (hold.status !== "held") throw new Error("The stand-in didn't start");
        const events: SessionEvent[] = [];
        const options = sessionOptions(hold.folder, {
          ...reply,
          model: "any",
          call: async () => LONG,
          token: madeUpTokens.token,
          onEvent: (event) => events.push(event),
        });
        const session = await openSession(hold, options, reply.tools);
        if (session === "not-ours") throw new Error("Not ours");
        await session.sendAndWait({ prompt: reply.message }, scaledTestTimeout(30_000));
        expect(heard(events)).toEqual(heard(real.events));
        expect(callsEnded(events)).toEqual(callsEnded(real.events));
      } finally {
        await fake.stop();
      }
    },
    scaledTestTimeout(60_000),
  );
});

/** The headers a request may have, by name: not each has them all. What they hold is searched. */
const HEADERS = [
  "accept",
  "accept-encoding",
  "authorization",
  "content-length",
  "content-type",
  "host",
  "user-agent",
  "x-client-session-id",
  "x-initiator",
  "x-interaction-type",
];

/** The body's fields. */
const FIELDS = ["messages", "model", "stream", "stream_options", "tools"];
