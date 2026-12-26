import { logFailure } from "../log.js";
import type { CopilotUse } from "./copilot/begin.js";
import type { CopilotRuntime } from "./copilot/runtime.js";
import type { TokenSource } from "./copilot/token-source.js";
import type { ModelList } from "./models.js";
import type { AssistantEngine } from "./reply-target.js";

/**
 * What the assistant holds of Copilot's runtime (6.37c, ADR 0030). `assistantFeature` makes it, for
 * what a start and a quit do with the assistant's service loaded or not (#2884). Main's start-up
 * loads this and no more (#892): the runtime's code, and GitHub's SDK with it, loads at the first
 * need, so a sign-out, a turn-off, a change of provider and quitting load neither. What removes the
 * folders left is small, and loads once the window is open.
 */

export type CopilotHolderOptions = {
  /**
   * Where the person's tokens come from: the assistant's service, once it's loaded. Nothing's asked
   * of the holder that needs one before then, and asking never loads it (#2884).
   */
  readonly tokens: () => TokenSource | undefined;
  /** The app's data, where each run has a folder. */
  readonly userData: string;
  /** Where the runtime's program is: its own place, without one. */
  readonly path?: () => string;
};

/** See the top of this file. */
export type CopilotHolder = {
  /** The models the person's subscription lists, read through the runtime. */
  models(): Promise<ModelList>;
  /** Runs replies and drafts with `model`. */
  engine(model: string): AssistantEngine;
  /**
   * Removes what a crash left of earlier runs, whichever provider is chosen, if any. Once: a later
   * call waits for the same one. Never rejects.
   */
  sweep(): Promise<void>;
  /** Whether Copilot is the provider chosen now (`CopilotRuntime.chosen`). */
  chosen(isChosen: boolean): void;
  /**
   * Webforge is quitting: stops the runtime at once, if one was started, and waits for its folder to
   * go. None starts after it, whatever still asks. Never rejects.
   */
  stop(): Promise<void>;
  /**
   * Its sign-in has gone: stops the runtime, then removes every run's folder, one a crash or a
   * failed removal left included. No run starts before that's done. Never rejects.
   */
  clear(): Promise<void>;
};

export function createCopilotHolder(options: CopilotHolderOptions): CopilotHolder {
  /** The last removal of the folders left: every run waits for it. */
  let swept: Promise<void> | undefined;
  let runtime: Promise<CopilotRuntime> | undefined;
  /** How many times it was stopped: whatever began before one is given no hold after it. */
  let stops = 0;
  let quitting = false;
  /** Whether another provider was chosen last. */
  let left = false;
  const tokens: TokenSource = {
    token: async () => options.tokens()?.token() ?? { status: "not-signed-in" },
    refused: async (token, failure) => options.tokens()?.refused(token, failure) ?? "not-signed-in",
  };

  const removeLeft = async () => {
    try {
      const { sweepRunFolders } = await import("./copilot/run-folder.js");
      await sweepRunFolders(options.userData);
    } catch (error) {
      logFailure("Webforge could not remove the folders left of Copilot's", error);
    }
  };
  const sweep = () => {
    swept ??= removeLeft();
    return swept;
  };

  const stopRuntime = async () => {
    stops += 1;
    await runtime?.then(
      (loaded) => loaded.stop(),
      () => undefined,
    );
  };

  const load = async () => {
    const [{ createCopilotRuntime }, { runtimePath }] = await Promise.all([
      import("./copilot/runtime.js"),
      import("./copilot/runtime-path.js"),
    ]);
    const loaded = createCopilotRuntime({
      userData: options.userData,
      path: options.path ?? runtimePath,
      swept: sweep,
    });
    // It may have changed before there was a runtime to tell.
    loaded.chosen(!left);
    return loaded;
  };

  const hold = async (asked: number): ReturnType<CopilotRuntime["hold"]> => {
    if (quitting || stops !== asked) return { status: "stopped" };
    runtime ??= load().catch((error: unknown) => {
      // Code that couldn't be loaded isn't held on to: the next need tries again.
      runtime = undefined;
      throw error;
    });
    const loaded = await runtime;
    return stops === asked ? loaded.hold() : { status: "stopped" };
  };

  /** The runtime for a list, a reply or a draft that begins now: it waits for a token first. */
  const use = (): CopilotUse => {
    const asked = stops;
    return { hold: () => hold(asked), tokens };
  };

  return {
    models: async () => {
      const copilot = use();
      const { copilotModels } = await import("./copilot/copilot-models.js");
      // Another provider chosen while its token was fetched: nobody wants the list any more.
      return copilotModels({
        ...copilot,
        hold: async () => (left ? { status: "stopped" } : copilot.hold()),
      });
    },
    engine: (model) => ({
      runReply: async (request) => {
        const copilot = use();
        const { copilotReply } = await import("./copilot/copilot-reply.js");
        return copilotReply(copilot, model, request);
      },
      runDraft: async (request, { signal }) => {
        const copilot = use();
        const { copilotDraft } = await import("./copilot/copilot-draft.js");
        return copilotDraft(copilot, model, request, signal);
      },
    }),
    sweep,
    chosen: (isChosen) => {
      left = !isChosen;
      void runtime?.then(
        (loaded) => loaded.chosen(!left),
        () => undefined,
      );
    },
    stop: async () => {
      quitting = true;
      await stopRuntime();
      // A removal under way finishes too: quitting waits for this.
      await swept;
    },
    clear: () => {
      const before = swept;
      const stopped = stopRuntime();
      // In place at once, so a run asked for from now on waits for it.
      swept = Promise.all([before, stopped]).then(removeLeft);
      return swept;
    },
  };
}
