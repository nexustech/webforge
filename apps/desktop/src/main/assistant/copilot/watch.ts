import type { SessionEvent } from "@microsoft/copilot-sdk";
import { IDLE_MS } from "../chat-client.js";

/**
 * How long a model call through Copilot may take to start: a model may think for minutes before its
 * first word, and the runtime gives no sign of it.
 */
const FIRST_MS = 5 * 60_000;

/**
 * Calls `late` once an exchange has taken `totalMs`, or without it, once nothing arrives any more
 * (6.37c): a model call has {@link FIRST_MS} to start, and then as long between events as any
 * stream has (`IDLE_MS`). A tool call or a question to the person counts against neither.
 */
export function createWatch(late: () => void, totalMs?: number) {
  let limit = totalMs ?? FIRST_MS;
  /** How many calls of ours are being answered. */
  let answering = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restart = () => {
    if (totalMs !== undefined && timer !== undefined) return;
    clearTimeout(timer);
    if (answering === 0 && !stopped) timer = setTimeout(late, limit);
  };
  restart();
  return {
    heard: ({ type }: Pick<SessionEvent, "type">): void => {
      if (type === "assistant.turn_start" || type === "model.call_failure") limit = FIRST_MS;
      if (type === "assistant.streaming_delta" || type === "assistant.reasoning_delta") {
        limit = IDLE_MS;
      }
      restart();
    },
    /** Gives `answer`, nothing counted until it's there. */
    during: async <T>(answer: Promise<T>): Promise<T> => {
      answering += 1;
      restart();
      try {
        return await answer;
      } finally {
        answering -= 1;
        restart();
      }
    },
    stop: (): void => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
