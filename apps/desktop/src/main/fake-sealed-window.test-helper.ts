import type { SealedWindow } from "./sealed-windows.js";

/** A sealed window with no page: a test asks and answers as its page would, or as it never does. */
export function fakeSealedWindow<Job>(
  origin: string,
  respond: (request: Request) => Promise<Response>,
) {
  let gone: (exitCode?: number) => void = () => undefined;
  const window: SealedWindow & { destroyed: boolean } = {
    destroyed: false,
    processId: () => 7,
    onGone: (listener) => {
      gone = listener;
    },
    destroy() {
      window.destroyed = true;
    },
  };
  const get = (path: string) => respond(new Request(`${origin}${path}`));
  return {
    window,
    get,
    post: (path: string, body: string | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>) =>
      respond(
        new Request(`${origin}${path}`, { method: "POST", body, duplex: "half" } as RequestInit),
      ),
    /** Asks for the next job: it answers once there is one. */
    next: async () => (await get("/next")).json() as Promise<Job>,
    /** Its process goes. */
    crash: (exitCode = 5) => gone(exitCode),
    /** Its window closes. */
    close: () => gone(),
  };
}
