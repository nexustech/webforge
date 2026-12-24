import type { CustomComponent } from "./contract.js";

/**
 * What each component was defined with, by what `defineCustomComponent` gave it back: kept here and
 * not on the object, so no component can come to depend on how it's kept.
 */
const definitions = new WeakMap<object, unknown>();

/** Keeps `definition`, as it was written: nothing is checked until {@link definitionOf} reads it. */
export function define(definition: unknown): CustomComponent {
  const made = Object.freeze({});
  definitions.set(made, definition);
  // Empty, as its one key is only in the types.
  return made as CustomComponent;
}

/** What `made` was defined with, or undefined if `defineCustomComponent` didn't make it. */
export const definitionOf = (made: unknown): unknown =>
  typeof made === "object" && made !== null ? definitions.get(made) : undefined;
