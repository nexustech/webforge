import type { CallEntry } from "./call-judge.test-helper.js";

// What a row of the calls check says of one call to main (#3100): `docs/extending.md` (_IPC
// domains_) says which row is right, and how to write an entry. Each domain's rows are in `rows/`,
// its entries in `<domain>-entries.test-helper.tsx`, and `<domain>.test.tsx` tries them;
// `call-table.test-helper.ts` lists the domains.
//
// Its limit: a row says that a call is tried, not that every place making it is. A second button
// that makes the same call needs an entry of its own, and nothing here asks for it.

/** One call's row. */
export type CallRow =
  /** Somebody waits for it: each place it's made from that the judge tries. */
  | { readonly covered: readonly [CallEntry, ...CallEntry[]] }
  /** Somebody waits for it, and no entry is written yet (#3038's parts 2b and later). */
  | "not covered yet"
  /**
   * Nobody waits for it, so its failure is only logged: what kind it is, and why. A call that can
   * answer *failed* also says who hears of that.
   */
  | {
      readonly nobodyWaits:
        | "a log"
        | "a clean-up"
        | "kept for next time"
        | "work behind the scenes";
      readonly why: string;
      readonly failureHeardBy?: string;
    }
  /** Nothing in the editor makes it yet: why it's there. */
  | { readonly notUsed: string };

/** A row for each call of `Calls`: one missing, or one for a call that's gone, doesn't compile. */
export type RowsOf<Calls> = { readonly [Method in keyof Calls]: CallRow };
