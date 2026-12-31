/** The reaches the assistant's consent can be given for in this version (ADR 0026 §4). */
export const REACHES = ["this-computer", "openrouter", "server"] as const;

/** `reach`, if it's one this version knows. */
export const knownReach = (reach: string) => REACHES.find((each) => each === reach);

/** Where requests go, or a consent was given for: maybe a place only a newer version knows. */
type Reach = { readonly reach: string; readonly host?: unknown };

/**
 * Whether consent given for `given` covers requests going to `now` (§4): the same reach, and for
 * a named server the same host. Nothing leaves this computer for a local model, so any consent
 * covers that; a consent for a local model covers nothing that leaves it. One given in a newer
 * version for somewhere this one doesn't know covers nothing, and nothing covers such a place.
 */
export const covers = (given: Reach | null, now: Reach): boolean =>
  given !== null &&
  knownReach(given.reach) !== undefined &&
  knownReach(now.reach) !== undefined &&
  (now.reach === "this-computer" ||
    (given.reach === now.reach && (now.reach !== "server" || given.host === now.host)));
