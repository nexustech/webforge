import { toast } from "@webforge/editor-ui";
import { useEffect, useEffectEvent, useState } from "react";
import { type CallMainOptions, callMain } from "../call-main.js";
import type { Loaded } from "./loaded.js";

/**
 * What a load is of (#2009), as an effect's dependencies are: a new key, one with any of its values
 * changed (`Object.is`), loads again, and the same key keeps what was read.
 */
export type LoadKey = readonly unknown[];

/** Whether `a` and `b` are the same key: each value the same. */
const sameKey = (a: LoadKey | undefined, b: LoadKey | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index])));

/** What was last read, and for which key; no key while nothing's asked. */
type Kept<T> = { readonly key: LoadKey | undefined; readonly loaded: Loaded<T> };

const LOADING = { status: "loading" } as const;

/**
 * Something a component reads from main (#2009), as it stands: `loading` while `load` runs for
 * `key`, then `ready` with its answer, or `failed` once it rejects, logged by `options.context`
 * as {@link callMain} logs it, and `options.failed` said while the answer is still wanted.
 *
 * A new `key` shows `loading` as it's drawn, never the last key's answer, and loads again once
 * drawn; an answer for a key gone, or after the component has, sets nothing. While `key` is
 * `undefined` (a dialog that's closed, Netlify before signing in) nothing is asked, and what was
 * read last is still given, so a dialog keeps its content as it closes; the next key loads afresh,
 * even the same one again. So something that isn't a dialog draws nothing from it while its key
 * is `undefined`. Before any key it's `loading`. `load` and `options` are read as the load
 * starts, so they needn't be the same objects each render.
 */
export function useLoaded<T>(
  key: LoadKey | undefined,
  load: () => Promise<T>,
  options: CallMainOptions,
): Loaded<T> {
  const [kept, setKept] = useState<Kept<T>>(() => ({ key, loaded: LOADING }));
  let shown = kept;
  if (!sameKey(kept.key, key)) {
    shown = { key, loaded: key === undefined ? kept.loaded : LOADING };
    setKept(shown);
  }
  // Read as the load starts: what it calls isn't what it's keyed on. Logged however it ends; said
  // only if it's still wanted (below).
  const start = useEffectEvent(() => ({
    // said: useLoaded() says `failed` itself, or gives its caller `failed` to show.
    answer: callMain(async () => ({ value: await load() }), { context: options.context }),
    failed: options.failed,
  }));
  // The key kept: the same array until a value in it changes.
  const current = shown.key;
  useEffect(() => {
    if (current === undefined) return undefined;
    let live = true;
    const { answer: answered, failed } = start();
    void answered.then((answer) => {
      if (live) {
        if (answer === undefined && failed !== undefined) toast.error(failed);
        const loaded: Loaded<T> =
          answer === undefined ? { status: "failed" } : { status: "ready", value: answer.value };
        // Only while it's still the key kept: one drawn since, not yet committed, keeps its read.
        setKept((now) => (now.key === current ? { key: current, loaded } : now));
      }
    });
    return () => {
      live = false;
    };
  }, [current]);
  return shown.loaded;
}
