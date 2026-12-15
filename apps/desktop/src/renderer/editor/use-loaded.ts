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
 * and `options.failed` said, as {@link callMain} does.
 *
 * A new `key` shows `loading` as it's drawn, never the last key's answer, and loads again once
 * drawn; an answer for a key gone, or after the component has, sets nothing. While `key` is
 * `undefined` (a dialog that's closed, Netlify before signing in) nothing is asked, and what was
 * read last is still given, so a dialog keeps its content as it closes; the next key loads afresh,
 * even the same one again. Before any key it's `loading`: draw nothing from it then. `load` and
 * `options` are read as the load starts, so they needn't be the same objects each render.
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
  // Read as the load starts: what it calls isn't what it's keyed on.
  const start = useEffectEvent(() => callMain(async () => ({ value: await load() }), options));
  // The key kept: the same array until a value in it changes.
  const current = shown.key;
  useEffect(() => {
    if (current === undefined) return undefined;
    let live = true;
    void start().then((answer) => {
      if (live) {
        setKept({
          key: current,
          loaded:
            answer === undefined ? { status: "failed" } : { status: "ready", value: answer.value },
        });
      }
    });
    return () => {
      live = false;
    };
  }, [current]);
  return shown.loaded;
}
