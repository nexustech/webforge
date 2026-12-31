import type { MainAsks } from "./say-while-slow.js";

/** Main's events for {@link MainAsks}, sent by hand: nobody listens once the work is over. */
export function mainForTest() {
  const listeners = { chosen: new Set<() => void>(), unsaved: new Set<() => void>() };
  const listenIn = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };
  const tell = (set: Set<() => void>) => () => {
    for (const listener of set) listener();
  };
  return {
    onChosen: listenIn(listeners.chosen),
    onAskingUnsaved: listenIn(listeners.unsaved),
    chosen: tell(listeners.chosen),
    askingUnsaved: tell(listeners.unsaved),
    listening: () => listeners.chosen.size + listeners.unsaved.size,
  } satisfies MainAsks & Record<string, unknown>;
}
