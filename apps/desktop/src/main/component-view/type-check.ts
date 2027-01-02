import { COMPONENT_SOURCE_MAX, type ComponentProblem } from "@webforge/model";
import { COMPONENT_TYPE_CHECK, createTextProcess } from "../text-process.js";
import type { WorkerProcess } from "../worker-process.js";

/** What a component's types say is wrong with it: in its code, and in what it says of itself. */
export type FoundInTypes = {
  readonly found: readonly ComponentProblem[];
  readonly inDescription: readonly ComponentProblem[];
};

/** Checks a component's types; see {@link createTypeCheck}. */
export type TypeCheck = {
  /** What `source`'s types say, until `stopped`; undefined where they couldn't be checked. Never rejects. */
  check(source: string, stopped: AbortSignal): Promise<FoundInTypes | undefined>;
  /** The code view opened: the process starts, so its first check doesn't wait for that. */
  open(): void;
  /** It closed: the process ends, whatever it's doing. */
  close(): void;
  /** The site closed too: nothing of its components is kept. */
  forget(): void;
};

/** How long one check may take. A source near the limit took 8 to 14 s on a busy computer. */
const CHECK_MS = 20_000;

/** How long a newer text waits for the check of an older one, before that one's process is ended. */
const NEWER_WAITS_MS = 2_000;

/** A text asked about, and how it's given up on while it waits. */
type Ask = {
  readonly source: string;
  readonly waiting: AbortController;
  /** Whoever asked no longer wants it. */
  readonly stopped: AbortSignal;
};

/**
 * Checks the types of a site's own components (#2167, ADR 0028 point 8) in a utility process that
 * does nothing else, so a source written to hang TypeScript or fill its memory ends that alone.
 * Nothing of a component runs there: see {@link createTextProcess} for when it starts and stops.
 *
 * - **Only the newest text waits.** One asked about while another is checked takes the place of any
 *   still waiting.
 * - **An older text doesn't hold it up:** its check has {@link NEWER_WAITS_MS} more, then its process
 *   ends, or, if it's only starting, goes on to the newer one. The older isn't taken for one that
 *   hangs, so it's checked again if it's asked about again.
 * - **One that hangs or fills its memory** isn't tried again until it changes.
 */
export function createTypeCheck(
  startWorker: (serviceName: string) => WorkerProcess,
  onCrash: (exitCode: number) => void,
): TypeCheck {
  const process = createTextProcess<"check-types">(
    {
      serviceName: COMPONENT_TYPE_CHECK,
      job: (source) => ({ type: "check-types", source }),
      runMs: CHECK_MS,
      triedTwice: false,
      sizeOf: (outcome) => JSON.stringify(outcome).length,
      failed: "Webforge could not check the types of a site's own component",
    },
    startWorker,
    onCrash,
  );
  /** The text being checked, and the newest one waiting for it. */
  let current: Ask | undefined;
  let next: Ask | undefined;
  let ending: ReturnType<typeof setTimeout> | undefined;

  const letItEnd = () => {
    clearTimeout(ending);
    ending = undefined;
  };
  const dropNext = () => {
    next?.waiting.abort();
    next = undefined;
  };
  /** Nothing waits any more, and the process ends by `end`. */
  const endBy = (end: () => void) => () => {
    letItEnd();
    dropNext();
    end();
  };

  const queue = (ask: Ask) => {
    if (current === undefined) {
      current = ask;
      return;
    }
    // The very text waiting: one check answers both.
    if (next?.source === ask.source && !next.stopped.aborted) return;
    dropNext();
    // The very text being checked: its answer is this one's too.
    if (current.source === ask.source) return letItEnd();
    next = ask;
    // From the first newer one: typing on doesn't give the older more time.
    const older = current;
    ending ??= setTimeout(() => {
      older.waiting.abort();
      process.stopReading();
    }, NEWER_WAITS_MS);
  };
  const ended = (ask: Ask) => {
    if (ask === next) next = undefined;
    if (ask !== current) return;
    letItEnd();
    current = next;
    next = undefined;
  };

  return {
    check: async (source, stopped) => {
      if (source.length > COMPONENT_SOURCE_MAX || stopped.aborted) return undefined;
      const ask: Ask = { source, waiting: new AbortController(), stopped };
      queue(ask);
      const signal = AbortSignal.any([ask.waiting.signal, stopped]);
      const result = await process.run(source, { signal });
      ended(ask);
      if (result.type !== "types-checked") return undefined;
      const { found, inDescription } = result;
      return { found, inDescription };
    },
    open: process.start,
    close: endBy(process.stop),
    forget: endBy(process.forget),
  };
}
