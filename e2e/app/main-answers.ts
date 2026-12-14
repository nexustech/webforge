import type { WebforgeApp } from "./launch.js";

/**
 * How main answers a call in a test: with `answer` in place of its own, or with its own after
 * `holdMs`.
 */
type MainAnswer = { readonly answer: unknown } | { readonly holdMs: number };

/**
 * Changes how main answers the renderer's `channel` (an `ipcMain.handle` channel), as `how` says,
 * until the function it returns puts main's own handler back. Through Electron's own table of
 * handlers: nothing in the app is there for the test. As a cold, busy machine holds the canvas's
 * CSS (canvas-cover.spec.ts), or as a disk refuses a save (dialog-fit's "Not saved", #2447).
 */
export async function answerInMain(
  app: WebforgeApp,
  channel: string,
  how: MainAnswer,
): Promise<() => Promise<void>> {
  await app.evaluate(
    ({ ipcMain }, { channel, how }) => {
      type Handler = (...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers?: Map<string, Handler> })
        ._invokeHandlers;
      const global = globalThis as { e2eOwnHandlers?: Map<string, Handler> };
      const own = global.e2eOwnHandlers?.get(channel) ?? handlers?.get(channel);
      if (handlers === undefined || own === undefined) {
        throw new Error(`Electron's table of handlers has changed, or nothing answers ${channel}`);
      }
      global.e2eOwnHandlers = new Map([...(global.e2eOwnHandlers ?? []), [channel, own]]);
      handlers.set(
        channel,
        "answer" in how
          ? () => how.answer
          : async (...args: unknown[]) => {
              await new Promise((resolve) => setTimeout(resolve, how.holdMs));
              return own(...args);
            },
      );
    },
    { channel, how },
  );
  return () => mainAnswersAgain(app, channel);
}

/** Puts main's own handler of `channel` back, after {@link answerInMain}; nothing if it's there. */
export function mainAnswersAgain(app: WebforgeApp, channel: string): Promise<void> {
  return app.evaluate(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers?: Map<string, Handler> })
      ._invokeHandlers;
    const global = globalThis as { e2eOwnHandlers?: Map<string, Handler> };
    const own = global.e2eOwnHandlers?.get(channel);
    if (handlers !== undefined && own !== undefined) handlers.set(channel, own);
    global.e2eOwnHandlers?.delete(channel);
  }, channel);
}
