import { emitter } from "@webforge/model/emitter";
import { createStore, type StoreApi } from "zustand/vanilla";

/** A saved version to republish (4.6b): its id, and its name as Version History shows it. */
export type VersionToRepublish = { readonly id: string; readonly name: string };

/**
 * What passes between Version History and Publish (4.6b): Version History asks for a version to be
 * republished, which Publish answers by asking where; Publish says when what's known of the site's
 * publishes has changed, and Version History lists its versions again, with where each was published.
 */
export type PublishRequests = {
  /** Asks for `version` to be republished; nothing happens while Publish isn't there to answer. */
  republish(version: VersionToRepublish): void;
  /** Answers each request to republish with `handler`, until the returned function is called. */
  onRepublish(handler: (version: VersionToRepublish) => void): () => void;
  /** Says a publish or a republish has ended, or what became of an earlier one is known (#3178). */
  published(): void;
  /** Calls `listener` each time {@link published} says so; returns a function that stops. */
  onPublished(listener: () => void): () => void;
  /** Whether a publish or a republish is under way, which Publish says. */
  readonly running: StoreApi<boolean>;
};

/** A {@link PublishRequests}, one per window. */
export function createPublishRequests(): PublishRequests {
  let handler: ((version: VersionToRepublish) => void) | undefined;
  const listeners = emitter();
  return {
    running: createStore<boolean>()(() => false),
    republish(version) {
      handler?.(version);
    },
    onRepublish(next) {
      handler = next;
      return () => {
        if (handler === next) handler = undefined;
      };
    },
    published() {
      listeners.emit();
    },
    onPublished(listener) {
      return listeners.add(listener);
    },
  };
}
