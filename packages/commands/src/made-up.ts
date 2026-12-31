import type { CommandHost, StartingWords } from "./types.js";

/** What names one component's code in {@link madeUpRecord}: its type, which has no line break, first. */
const keyOf = ({ type, source }: { readonly type: string; readonly source: string }) =>
  `${type}\n${source}`;

/**
 * A host's record of what's known of starting words (#2169), in memory only: by the component's
 * type and its very code, so an Undo of a change finds the earlier code's again. What it doesn't
 * know it asks of `under`: a held reply's draft, of the site's own record.
 */
export function madeUpRecord(under?: Pick<CommandHost["madeUp"], "of">): CommandHost["madeUp"] {
  const known = new Map<string, StartingWords>();
  return {
    of: (component) => known.get(keyOf(component)) ?? under?.of(component),
    set: (component, words) => {
      known.set(keyOf(component), words);
    },
  };
}
