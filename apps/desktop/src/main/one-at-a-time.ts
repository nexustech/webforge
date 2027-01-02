/** Something done one at a time, each ended by the next: see {@link createOneAtATime}. */
export type OneAtATime = {
  /** Ends the one under way and begins another: its signal aborts once it's ended in turn. */
  begin(): AbortSignal;
  /** Ends the one under way, if there is one. */
  end(): void;
};

/**
 * Something done one at a time, such as a sign-in (#2865) or asking Netlify what became of a publish
 * (#3178): ended at once by the next, or by whoever calls `end`, even while it's still reading or
 * loading what it needs. Each checks its signal after everything it awaits.
 */
export function createOneAtATime(): OneAtATime {
  let current: AbortController | undefined;
  const end = () => current?.abort();
  return {
    begin: () => {
      end();
      current = new AbortController();
      return current.signal;
    },
    end,
  };
}
