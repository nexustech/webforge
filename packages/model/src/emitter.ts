// One kind of event, and who listens to it (#1973): the engine's canvas events and the editor's
// registries share it, so a listener set is written once. A declared subpath,
// `@webforge/model/emitter`, with no imports, so main and workers could use it too.

/** Listeners to one kind of event. */
export type Emitter<T> = {
  /** Listens to every `emit` from now on; returns how to stop. */
  add(listener: (value: T) => void): () => void;
  /** Tells every listener, in the order they were added. */
  emit(value: T): void;
};

/** A new {@link Emitter}, with no listeners. */
export function emitter<T = void>(): Emitter<T> {
  const listeners = new Set<(value: T) => void>();
  return {
    add(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(value) {
      for (const listener of listeners) listener(value);
    },
  };
}
