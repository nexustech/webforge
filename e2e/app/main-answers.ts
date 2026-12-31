import type { WebforgeApp } from "./launch.js";

/**
 * How main answers a call in a test: with `answer` in place of its own (once it has answered `after`
 * calls itself, if given), with its own after `holdMs`, not at all as it `fails`, or, `held`, not until
 * main answers for itself again, then with `answer` if there's one (a save that stays "Saving…" for as
 * long as a test looks, #2515).
 */
type MainAnswer =
  | { readonly answer: unknown; readonly after?: number }
  | { readonly holdMs: number }
  | { readonly fails: true }
  | { readonly held: true; readonly answer?: unknown };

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
      const global = globalThis as {
        e2eOwnHandlers?: Map<string, Handler>;
        e2eHeld?: { channel: string; resolve: () => void }[];
      };
      const own = global.e2eOwnHandlers?.get(channel) ?? handlers?.get(channel);
      if (handlers === undefined || own === undefined) {
        throw new Error(`Electron's table of handlers has changed, or nothing answers ${channel}`);
      }
      global.e2eOwnHandlers = new Map([...(global.e2eOwnHandlers ?? []), [channel, own]]);
      let ownCalls = 0;
      handlers.set(channel, async (...args: unknown[]) => {
        if ("after" in how && ownCalls < (how.after ?? 0)) {
          ownCalls += 1;
          return own(...args);
        }
        if ("fails" in how) throw new Error("E2E: main couldn't answer");
        if ("held" in how) {
          await new Promise<void>((resolve) => {
            global.e2eHeld = [...(global.e2eHeld ?? []), { channel, resolve }];
          });
        } else if ("holdMs" in how) {
          await new Promise((resolve) => setTimeout(resolve, how.holdMs));
        }
        return "answer" in how ? how.answer : own(...args);
      });
    },
    { channel, how },
  );
  return () => mainAnswersAgain(app, channel);
}

/** Puts main's own handler of `channel` back, after {@link answerInMain}; nothing if it's there. */
function mainAnswersAgain(app: WebforgeApp, channel: string): Promise<void> {
  return app.evaluate(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers?: Map<string, Handler> })
      ._invokeHandlers;
    const global = globalThis as {
      e2eOwnHandlers?: Map<string, Handler>;
      e2eHeld?: { channel: string; resolve: () => void }[];
    };
    const own = global.e2eOwnHandlers?.get(channel);
    if (handlers !== undefined && own !== undefined) handlers.set(channel, own);
    global.e2eOwnHandlers?.delete(channel);
    // Those held are answered now.
    const held = global.e2eHeld ?? [];
    global.e2eHeld = held.filter((each) => each.channel !== channel);
    for (const each of held) if (each.channel === channel) each.resolve();
  }, channel);
}
