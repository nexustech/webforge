import { emitter } from "@webforge/model/emitter";

/** What an area registers for the window or the editor to draw: named by a unique `id`. */
export type Registered = { readonly id: string };

/**
 * A list areas add to and the window or the editor draws (#2006): the window's dialogs, the
 * editor's overlays. Each is drawn in the order it was registered.
 */
export type Registry<T extends Registered> = {
  /** Adds `item` and returns a function that removes it. Ids must be unique. */
  register(item: T): () => void;
  /** What's registered, in order; the same list until something comes or goes. */
  list(): readonly T[];
  /** Calls `listener` after something is added or removed; returns a function that stops it. */
  subscribe(listener: () => void): () => void;
};

/** Creates an empty registry of `kind`s ("dialog"), which a duplicate id's error names. */
export function createRegistry<T extends Registered>(kind: string): Registry<T> {
  let items: readonly T[] = [];
  const listeners = emitter();
  const changed = () => {
    listeners.emit();
  };
  return {
    register(item) {
      if (items.some((each) => each.id === item.id)) {
        throw new Error(`The ${kind} "${item.id}" is already registered`);
      }
      items = [...items, item];
      changed();
      return () => {
        if (!items.includes(item)) return;
        items = items.filter((each) => each !== item);
        changed();
      };
    },
    list: () => items,
    subscribe(listener) {
      return listeners.add(listener);
    },
  };
}
