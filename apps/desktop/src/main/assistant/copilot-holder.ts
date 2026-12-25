import type { AssistantEngine } from "./assistant-engine.js";
import type { CopilotUse } from "./copilot/begin.js";
import type { CopilotRuntime } from "./copilot/runtime.js";
import type { TokenSource } from "./copilot/token-source.js";
import type { ModelList } from "./models.js";

/**
 * What the assistant holds of Copilot's runtime (6.37c, ADR 0030). Main's start-up loads this and
 * no more (#892): the runtime's code, and GitHub's SDK with it, loads at the first need, so a
 * sign-out, a turn-off, a change of provider and quitting load neither.
 */

export type CopilotHolderOptions = TokenSource & {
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
  /** Removes what a crash left of earlier runs. Once: a later call waits for the same one. */
  sweep(): Promise<void>;
  /** Whether Copilot is the provider chosen now (`CopilotRuntime.chosen`). */
  chosen(isChosen: boolean): void;
  /** Stops the runtime at once, if one was started. Never rejects. */
  stop(): Promise<void>;
};

export function createCopilotHolder(options: CopilotHolderOptions): CopilotHolder {
  let swept: Promise<void> | undefined;
  let runtime: Promise<CopilotRuntime> | undefined;
  /** How many times it was stopped: a hold asked for before one gives none after it. */
  let stops = 0;

  const sweep = () => {
    swept ??= import("./copilot/run-folder.js").then(({ sweepRunFolders }) =>
      sweepRunFolders(options.userData),
    );
    return swept;
  };

  const load = async () => {
    const [{ createCopilotRuntime }, { runtimePath }] = await Promise.all([
      import("./copilot/runtime.js"),
      import("./copilot/runtime-path.js"),
    ]);
    return createCopilotRuntime({
      userData: options.userData,
      path: options.path ?? runtimePath,
      swept: sweep(),
    });
  };

  const hold: CopilotRuntime["hold"] = async () => {
    const before = stops;
    runtime ??= load().catch((error: unknown) => {
      // Code that couldn't be loaded isn't held on to: the next need tries again.
      runtime = undefined;
      throw error;
    });
    const loaded = await runtime;
    return stops === before ? loaded.hold() : { status: "stopped" };
  };

  const use: CopilotUse = { hold, tokens: options };

  return {
    models: async () => {
      const { copilotModels } = await import("./copilot/copilot-models.js");
      return copilotModels(use);
    },
    engine: (model) => ({
      runReply: async (request) => {
        const { copilotReply } = await import("./copilot/copilot-reply.js");
        return copilotReply(use, model, request);
      },
      runDraft: async (request, { signal }) => {
        const { copilotDraft } = await import("./copilot/copilot-draft.js");
        return copilotDraft(use, model, request, signal);
      },
    }),
    sweep,
    chosen: (isChosen) =>
      void runtime?.then(
        (loaded) => loaded.chosen(isChosen),
        () => undefined,
      ),
    stop: async () => {
      stops += 1;
      await (await runtime?.catch(() => undefined))?.stop();
    },
  };
}
