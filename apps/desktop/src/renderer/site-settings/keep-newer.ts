import { sameJson } from "@webforge/model";

// Settings can stay open while an AI app, or an Undo, changes the site. Save then writes only what
// the person changed (#3126): what differs between `opened`, as Settings opened, and `saved`, as
// they left it. The rest stays as it is `now`.

/**
 * `now`, with each setting the person changed as they `saved` it; one they removed goes. The
 * settings of each list in `together` mean something only as a set, so a change to one takes all.
 */
export function keepNewer<T extends object>(
  opened: T,
  saved: T,
  now: T,
  together: readonly (readonly (keyof T)[])[] = [],
): T {
  const kept: Partial<T> = { ...now };
  for (const key of new Set([...Object.keys(opened), ...Object.keys(saved)]) as Set<keyof T>) {
    const set = together.find((each) => each.includes(key)) ?? [key];
    if (set.every((each) => sameJson(opened[each], saved[each]))) continue;
    for (const each of set) {
      if (saved[each] === undefined) delete kept[each];
      else kept[each] = saved[each];
    }
  }
  // Each setting is `now`'s or `saved`'s, and both are whole.
  return kept as T;
}

/**
 * A list both sides can add to, entry by entry: `now`, without the entries the person took out and
 * with those they added, last. `keyOf` tells entries apart; one edited is one out and one in.
 */
export function keepNewerEntries<T>(
  opened: readonly T[],
  saved: readonly T[],
  now: readonly T[],
  keyOf: (entry: T) => string,
): readonly T[] {
  if (sameJson(opened, saved)) return now;
  // Nothing newer: the list as the person left it, in their order.
  if (sameJson(opened, now)) return saved;
  const before = new Map(opened.map((entry) => [keyOf(entry), entry]));
  const after = new Map(saved.map((entry) => [keyOf(entry), entry]));
  const untouched = (key: string) => sameJson(before.get(key), after.get(key));
  return [
    ...now.filter((entry) => untouched(keyOf(entry))),
    ...[...after].flatMap(([key, entry]) => (untouched(key) ? [] : [entry])),
  ];
}
