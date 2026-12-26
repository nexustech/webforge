import type { CopilotSession, CreateSessionOptions, SessionEvent } from "@microsoft/copilot-sdk";
import { inTime } from "../../in-time.js";
import type { ChatTool } from "../chat-client.js";
import { REPLY_CAPS } from "../reply-rules.js";
import { memoryFiles } from "./memory-files.js";
import type { RuntimeHold } from "./runtime.js";
import type { TokenSource } from "./token-source.js";

/**
 * One conversation with Copilot's runtime, a reply's or a draft's (6.37c, ADR 0030): given
 * Webforge's text and tools, and nothing of the runtime's own. The runtime is an assistant for
 * programmers, with a prompt and tools to read files and run commands, so what's left out is said
 * in layers, each holding if the one before it fails:
 * 1. **Asked for:** exactly our tools by name, and our system text in place of its own.
 * 2. **Refused:** a permission for anything but our tools, and our message put back as the
 *    runtime has added the date to it.
 * 3. **Checked:** its tool list, before the first message ({@link openSession}) and at each call to
 *    a name that isn't ours, and the system text it says it sent (`exchange.ts`).
 * 4. **Tested:** `copilot-guard.test.ts` reads the whole request the pinned runtime sends.
 */

/** What a session is opened for. */
export type SessionAsk = {
  readonly model: string;
  /** The system text: all of it. */
  readonly system: string;
  /** The one message it's sent. */
  readonly message: string;
  /** The tools it's offered: none for a draft. */
  readonly tools: readonly ChatTool[];
  /** Answers a call to one of them, for the model to read: the runtime waits for it. */
  readonly call: (call: SessionCall) => Promise<string>;
  readonly token: TokenSource["token"];
  readonly onEvent: (event: SessionEvent) => void;
};

export type SessionCall = { readonly id: string; readonly name: string; readonly input: unknown };

/**
 * How long each step of opening a session may take: it asks GitHub about the token first, which may
 * need a new one, and the program may still be loading on a slow computer.
 */
const OPEN_MS = 30_000;

/** How long the runtime may take to stop what one is doing, and to close it. */
const CLOSE_MS = 5_000;

/** The session's options: see the top of this file. */
export function sessionOptions(folder: RuntimeHold["folder"], ask: SessionAsk) {
  const names = new Set(ask.tools.map((tool) => tool.function.name));
  return {
    model: ask.model,
    clientName: "webforge",
    workingDirectory: folder.work,
    systemMessage: { mode: "replace", content: ask.system },
    tools: {
      // Each by its name, never `custom:*`: a list of none offers none.
      availableTools: [...names].map((name) => `custom:${name}`),
      definitions: ask.tools.map(({ function: { name, description, parameters } }) => ({
        name,
        description,
        parameters,
        // Offered from the start: it has no tool of its own to look for them with.
        defer: "never",
        handler: async (input: unknown, { toolCallId }: { readonly toolCallId: string }) => ({
          // What went wrong is in the text, as it is over HTTP.
          textResultForLlm: await ask.call({ id: toolCallId, name, input }),
          resultType: "success",
          // A long one is otherwise put in a file, for tools the model doesn't have to read.
          skipLargeOutputProcessing: true,
        }),
      })),
    },
    permissions: {
      onRequest: (request) =>
        request.kind === "custom-tool" && names.has(request.toolName)
          ? { kind: "approve-once" }
          : { kind: "reject" },
    },
    hooks: {
      handlers: {
        // The runtime puts the date and time before the message.
        onUserPromptTransformed: () => ({ modifiedTransformedPrompt: ask.message }),
      },
    },
    execution: { maxToolTurns: REPLY_CAPS.modelCalls },
    github: {
      telemetryEnabled: false,
      // Asked for as the session starts, and again if the token nears its end part way through.
      tokenProvider: async () => {
        const token = await ask.token();
        return token.status === "ok"
          ? { kind: "token", accessToken: token.token, expiresIn: token.secondsLeft }
          : { kind: "cancelled" };
      },
    },
    events: { streaming: true, onEvent: ask.onEvent },
    state: {
      infiniteSessions: { enabled: false },
      skipEmbeddingRetrieval: true,
      enableCrossSessionStore: false,
      createSessionFsProvider: memoryFiles,
    },
  } as const satisfies CreateSessionOptions;
}

/** Whether `session` offers the model exactly `tools`. Rejects if it can't say, or not in time. */
export async function offersOnly(
  session: CopilotSession,
  tools: readonly ChatTool[],
): Promise<boolean> {
  // Without it, a session that hasn't had a message yet may have no list to read.
  await inTime(OPEN_MS, session.rpc.tools.initializeAndValidate());
  const { tools: offered } = await inTime(OPEN_MS, session.rpc.tools.getCurrentMetadata());
  const names = (offered ?? []).map(({ name }) => name).sort();
  const ours = tools.map((tool) => tool.function.name).sort();
  return offered !== null && names.join(" ") === ours.join(" ");
}

/**
 * Opens a session, and checks that it offers our tools alone: `not-ours`, and closed, if it
 * doesn't. Rejects if the runtime refuses it, as when it was given no token, or takes too long, or
 * can't say what it offers: closed then too.
 */
export async function openSession(
  { client }: RuntimeHold,
  options: CreateSessionOptions,
  tools: readonly ChatTool[],
): Promise<CopilotSession | "not-ours"> {
  const opening = client.createSession(options);
  const session = await inTime(OPEN_MS, opening).catch((error: unknown) => {
    // One that opens after all isn't left open.
    void opening.then(closeSession, () => undefined);
    throw error;
  });
  let isOurs = false;
  try {
    isOurs = await offersOnly(session, tools);
  } finally {
    if (!isOurs) await closeSession(session);
  }
  return isOurs ? session : "not-ours";
}

/** Ends what `session` is doing and lets it go, for as long as the runtime answers. Never rejects. */
export async function closeSession(
  session: Pick<CopilotSession, "abort" | "disconnect">,
): Promise<void> {
  await inTime(CLOSE_MS, session.abort()).catch(() => undefined);
  await inTime(CLOSE_MS, session.disconnect()).catch(() => undefined);
}
