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
 * 3. **Checked:** its tool list, before the first message ({@link openSession}). Its system text
 *    isn't yet: 6.37c's second part checks what the runtime says it sent, with each reply.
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
  /** A tool of those whose success ends the turn, with no further model call. */
  readonly endingTool?: string;
  /** Answers a call to one of them. */
  readonly call: (call: SessionCall) => Promise<SessionAnswer>;
  readonly token: TokenSource["token"];
  readonly onEvent: (event: SessionEvent) => void;
};

export type SessionCall = { readonly id: string; readonly name: string; readonly input: unknown };
type SessionAnswer = { readonly text: string; readonly failed: boolean };

/**
 * How long each step of opening a session may take: it asks GitHub about the token first, which may
 * need a new one, and the program may still be loading on a slow computer.
 */
const OPEN_MS = 30_000;

/** How long it may take to close one. */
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
        ...(name === ask.endingTool ? { isTerminal: true } : {}),
        handler: async (input: unknown, { toolCallId }: { readonly toolCallId: string }) => {
          const { text, failed } = await ask.call({ id: toolCallId, name, input });
          return {
            textResultForLlm: text,
            resultType: failed ? "failure" : "success",
            // A long one is otherwise put in a file, for tools the model doesn't have to read.
            skipLargeOutputProcessing: true,
          };
        },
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

/** Whether `session` offers the model exactly `tools`: not if it can't say, or not in time. */
async function offersOnly(session: CopilotSession, tools: readonly ChatTool[]): Promise<boolean> {
  try {
    // Without it, a session that hasn't had a message yet may have no list to read.
    await inTime(OPEN_MS, session.rpc.tools.initializeAndValidate());
    const { tools: offered } = await inTime(OPEN_MS, session.rpc.tools.getCurrentMetadata());
    const names = (offered ?? []).map(({ name }) => name).sort();
    const ours = tools.map((tool) => tool.function.name).sort();
    return offered !== null && names.join(" ") === ours.join(" ");
  } catch {
    return false;
  }
}

/**
 * Opens a session, and checks that it offers our tools alone: `not-ours`, and closed, if it
 * doesn't. Rejects if the runtime refuses it, as when it was given no token, or takes too long.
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
  if (await offersOnly(session, tools)) return session;
  await closeSession(session);
  return "not-ours";
}

/** Lets `session` go, for as long as the runtime answers. Never rejects. */
async function closeSession(session: Pick<CopilotSession, "disconnect">): Promise<void> {
  await inTime(CLOSE_MS, session.disconnect()).catch(() => undefined);
}
