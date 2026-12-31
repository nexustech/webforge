import { runEach, throwAfter } from "@webforge/errors";
import { reportFailure } from "../log.js";

/** What a `register` collects as it goes, to undo it all at the end (#1973). */
export type Disposers = {
  /** Keeps `stop` to run at the end, and gives it back, so it can be added where it's made. */
  add<Stop extends () => void>(stop: Stop): Stop;
  /**
   * Runs everything added, newest first: what was added last may use what came before it, so it
   * goes first, as `connectAreas` removes areas. One that throws doesn't stop the rest; the first
   * error is thrown once all have run, and any after it are logged. A second call does nothing.
   */
  dispose(): void;
};

/**
 * The one way a `register` undoes what it did (#1973): start it with the removers made so far,
 * `add` each one made later, and return `dispose`. Before it, clean-up ran forward in some places,
 * backward in others and by hand in the rest.
 */
export function disposers(...first: readonly (() => void)[]): Disposers {
  const stops: (() => void)[] = [...first];
  return {
    add(stop) {
      stops.push(stop);
      return stop;
    },
    dispose() {
      const errors = runEach(stops.splice(0).toReversed(), (stop) => stop());
      // The rest to the log, not to the window's error reporting: a clean-up that fails is logged.
      throwAfter(errors, (rest) => {
        // silent: a clean-up, of something already gone from the screen.
        for (const error of rest) reportFailure("dispose", error);
      });
    },
  };
}
