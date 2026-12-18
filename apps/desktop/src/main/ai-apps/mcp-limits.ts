import type { AiRequest, AiResponse } from "../../shared/ipc/ai.js";
import { createPerMinute } from "../../shared/per-minute.js";
import type { AiBridge } from "./ai-ipc.js";

/** How many of each an app may ask in a minute (ADR 0021, security review). */
export const PER_MINUTE = { query: 120, command: 30 } as const;

/** How long an app's commands wait after the person declines one, doubling up to the most. */
export const DECLINED_BACK_OFF_MS = { first: 15_000, most: 5 * 60_000 } as const;

const TOO_FAST: AiResponse = {
  status: "busy",
  message: "Too many requests in the last minute: wait a little, then ask again.",
};
const BACKING_OFF: AiResponse = {
  status: "busy",
  message:
    "The person declined your last change. Wait before asking for another, and ask them first.",
};

/** What an app may ask now (S20, ADR 0021). */
export type AppLimits = {
  /**
   * `ask`, for app `appId`: `busy` at once past its rate, or while it backs off after a decline.
   * `before` runs once the request is let through, just before it is asked (the version before an
   * app's changes, S20).
   */
  /**
   * Asks `request` of `answer` (the window by default) on `appId`'s behalf, within its limits;
   * `before` runs once it's let through.
   */
  ask(
    appId: string,
    request: AiRequest,
    before?: () => Promise<void>,
    answer?: (request: AiRequest, late: (response: AiResponse) => void) => Promise<AiResponse>,
  ): Promise<AiResponse>;
  /** Forgets app `appId`: it was removed. */
  forget(appId: string): void;
};

/**
 * Limits on each app's requests, over `ask` (S20, ADR 0021): {@link PER_MINUTE} queries and
 * commands, and after the person declines a command, none for {@link DECLINED_BACK_OFF_MS},
 * doubling with each further decline. Only the person's own decline: a question that closed
 * unanswered, as the app gave up or its site closed, is none (5.34, UA-1). The bridge lets each
 * app have one command in flight.
 */
export function createAppLimits(ask: AiBridge["ask"], now: () => number = Date.now): AppLimits {
  // Each app's requests of the last minute, by kind.
  const recent = {
    query: createPerMinute(PER_MINUTE.query, now),
    command: createPerMinute(PER_MINUTE.command, now),
  };
  type State = { backOffUntil: number; backOffMs: number };
  const apps = new Map<string, State>();
  const stateOf = (appId: string): State => {
    let state = apps.get(appId);
    if (state === undefined) {
      state = { backOffUntil: 0, backOffMs: DECLINED_BACK_OFF_MS.first };
      apps.set(appId, state);
    }
    return state;
  };
  return {
    async ask(appId, request, before, answer = (asked) => ask(asked)) {
      const state = stateOf(appId);
      const at = now();
      // Too many first, then the back-off: a request refused by either isn't counted.
      if (recent[request.kind].full(appId)) return TOO_FAST;
      if (request.kind === "command" && at < state.backOffUntil) return BACKING_OFF;
      recent[request.kind].count(appId);
      await before?.();
      // What the person made of a command: answered `waiting`, it's heard when they answer (#1364).
      const heard = (response: AiResponse) => {
        if (request.kind !== "command") return;
        if (response.status === "declined") {
          state.backOffUntil = now() + state.backOffMs;
          state.backOffMs = Math.min(state.backOffMs * 2, DECLINED_BACK_OFF_MS.most);
        } else if (response.status === "done") {
          state.backOffMs = DECLINED_BACK_OFF_MS.first;
        }
      };
      const response = await answer(request, heard);
      heard(response);
      return response;
    },
    forget(appId) {
      apps.delete(appId);
      recent.query.forget(appId);
      recent.command.forget(appId);
    },
  };
}
