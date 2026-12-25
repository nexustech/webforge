/** Something done one at a time, each ended by the next: see {@link createOneAtATime}. */
export type OneAtATime = {
  /** Ends the one under way and begins another: its signal aborts once it's ended in turn. */
  begin(): AbortSignal;
  /** Ends the one under way, if there is one. */
  end(): void;
};

/**
 * A sign-in, one at a time (#2865): ended at once by the next, a Cancel or a turn-off, even while
 * it's still reading or loading what it needs. Each checks its signal after everything it awaits.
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
