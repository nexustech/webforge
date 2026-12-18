import { type AiApi, type AiResponse, aiEvents, aiInternalChannels } from "../../shared/ipc/ai.js";
import type { CallEntry, Listen } from "./call.js";

/** What a request the renderer failed to answer gets: the app can try again. */
const FAILED: AiResponse = { status: "busy", message: "Webforge couldn't answer: try again." };

/** `window.webforge.ai`. */
export const aiApi = (call: CallEntry, listen: Listen): AiApi => ({
  onRequest(sessionId, answer) {
    /**
     * The requests being answered, by id, each with what its cancel calls. A function, not an
     * AbortSignal: the context bridge copies an object without its methods, but passes functions.
     */
    const answering = new Map<number, Set<() => void>>();
    const stop = listen(aiEvents.request, (id, request) => {
      const cancelled = new Set<() => void>();
      answering.set(id, cancelled);
      void answer(
        request,
        (listener) => {
          cancelled.add(listener);
        },
        // It waits on the person now: main lifts its time limit (5.34).
        () => void call(aiInternalChannels.asking, id).catch(() => undefined),
      )
        .catch(() => FAILED)
        .then((response) => call(aiInternalChannels.answer, id, response))
        .catch(() => undefined)
        .finally(() => answering.delete(id));
    });
    const stopCancels = listen(aiEvents.cancel, (id) => {
      const cancelled = answering.get(id);
      answering.delete(id);
      for (const listener of cancelled ?? []) listener();
    });
    void call(aiInternalChannels.listening, sessionId, true).catch(() => undefined);
    return () => {
      stop();
      stopCancels();
      void call(aiInternalChannels.listening, sessionId, false).catch(() => undefined);
    };
  },
  onBrief(open) {
    return listen(aiEvents.brief, (id, brief) => {
      open(brief, async (outcome) => {
        await call(aiInternalChannels.briefAnswer, id, outcome).catch(() => undefined);
      });
    });
  },
});
