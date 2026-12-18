/**
 * Something read from main, as it stands (#2007): still being read, read with its `value`, or not
 * read. A controller keeps one in its state for each thing it reads (Publish's, #2010's), so what
 * draws it says each case the same way.
 */
export type Loaded<T> =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: T }
  | { readonly status: "failed" };

/** `loaded`'s value once read, else `fallback`. */
export function loadedOr<T>(loaded: Loaded<T>, fallback: T): T {
  return loaded.status === "ready" ? loaded.value : fallback;
}
