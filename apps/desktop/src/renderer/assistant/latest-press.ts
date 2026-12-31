import { callMain } from "../call-main.js";

/** How a control's call to main came out. */
export type Pressed<T> =
  /** Main answered `value`, whatever that says. */
  | { readonly answered: true; readonly value: T; readonly latest: boolean }
  /** Main couldn't answer; it's logged. */
  | { readonly answered: false; readonly latest: boolean };

/**
 * One control's calls to main (#3085): `press` makes one, logs its failure by `context`, and says
 * whether it's still the control's latest (`latest`), as only the latest press's failure is said
 * beside it. An earlier one's, coming after, would say of the later press what isn't so.
 */
export function createLatestPress() {
  let presses = 0;
  return async <T>(context: string, call: () => Promise<T>): Promise<Pressed<T>> => {
    const mine = ++presses;
    // Wrapped, so an answer of nothing is still an answer.
    // said: createLatestPress() hands its caller whether to say it, and each one does.
    const answer = await callMain(async () => ({ value: await call() }), { context });
    const latest = mine === presses;
    return answer === undefined
      ? { answered: false, latest }
      : { answered: true, value: answer.value, latest };
  };
}
