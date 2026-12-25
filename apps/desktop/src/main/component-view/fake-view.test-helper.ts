import type { ViewAnswer, ViewJob } from "../../shared/component-view-protocol.js";
import type { ViewWindow } from "./view-window.js";

/** A view's window with no page: a test asks and answers as its page would, or as it never does. */
export function fakeView(origin: string, respond: (request: Request) => Promise<Response>) {
  let gone: (exitCode?: number) => void = () => undefined;
  const window: ViewWindow & { destroyed: boolean } = {
    destroyed: false,
    processId: () => 7,
    onGone: (listener: (exitCode?: number) => void) => {
      gone = listener;
    },
    destroy() {
      window.destroyed = true;
    },
  };
  const get = (path: string) => respond(new Request(`${origin}${path}`));
  const post = (id: string, body: string | ReadableStream<Uint8Array>) =>
    respond(
      new Request(`${origin}/result/${id}`, {
        method: "POST",
        body,
        duplex: "half",
      } as RequestInit),
    );
  return {
    window,
    get,
    post,
    /** Asks for the next job: it answers once there is one. */
    next: async () => (await get("/next")).json() as Promise<ViewJob>,
    answer: (job: ViewJob, answer: ViewAnswer) => post(job.id, JSON.stringify(answer)),
    /** Its process goes. */
    crash: (exitCode = 5) => gone(exitCode),
    /** Its window closes. */
    close: () => gone(),
  };
}

/** See {@link fakeView}. */
export type FakeView = ReturnType<typeof fakeView>;
