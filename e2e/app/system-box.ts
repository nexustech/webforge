import type { WebforgeApp } from "./launch.js";

/** What one of the system's message boxes asked. */
export type SystemBoxAsked = {
  readonly message: string;
  readonly detail: string;
  readonly buttons: readonly string[];
};

/**
 * Answers main's questions with `button` from now on, in place of the system's own message box,
 * which a test can't press: `asked` gives each one asked since.
 */
export async function answerSystemBox(
  app: WebforgeApp,
  button: string,
): Promise<{ asked(): Promise<SystemBoxAsked[]> }> {
  await app.evaluate(({ dialog }, button) => {
    const asked: SystemBoxAsked[] = [];
    Object.assign(globalThis, { e2eSystemBoxAsked: asked });
    Object.assign(dialog, {
      showMessageBox: async (...args: unknown[]) => {
        const { message, detail, buttons } = args.at(-1) as SystemBoxAsked;
        asked.push({ message, detail, buttons });
        const response = buttons.indexOf(button);
        if (response === -1) throw new Error(`No "${button}" in ${buttons.join(", ")}`);
        return { response, checkboxChecked: false };
      },
    });
  }, button);
  return {
    asked: () =>
      app.evaluate(
        () => (globalThis as unknown as { e2eSystemBoxAsked: SystemBoxAsked[] }).e2eSystemBoxAsked,
      ),
  };
}

/**
 * Leaves main's next question up, unanswered, in place of the system's own box, until main takes it
 * down itself: `up` says whether it still is.
 */
export async function leaveSystemBoxUp(app: WebforgeApp): Promise<{ up(): Promise<boolean> }> {
  await app.evaluate(({ dialog }) => {
    const box = { up: false };
    Object.assign(globalThis, { e2eSystemBox: box });
    Object.assign(dialog, {
      showMessageBox: (...args: unknown[]) =>
        new Promise((resolve) => {
          const { signal, cancelId } = args.at(-1) as { signal?: AbortSignal; cancelId?: number };
          box.up = true;
          signal?.addEventListener("abort", () => {
            box.up = false;
            resolve({ response: cancelId, checkboxChecked: false });
          });
        }),
    });
  });
  return {
    up: () =>
      app.evaluate(
        () => (globalThis as unknown as { e2eSystemBox: { up: boolean } }).e2eSystemBox.up,
      ),
  };
}
