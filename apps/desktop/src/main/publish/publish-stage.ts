/** The kinds of place a site is published to, as closing during a publish asks about them (#3178). */
export type PublishHost = "netlify" | "web-host";

/** A publish that closing now would leave unfinished, or unheard of. */
export type PublishAtStake = {
  readonly host: PublishHost;
  /** Aborted once closing no longer matters to it: it's live, it has ended, or it's cancelled. */
  readonly over: AbortSignal;
};

/** Whether a publish is at a stage where closing should ask first (#3178, #3233). */
export type PublishStage = {
  /** The publish at stake now, if there is one. */
  now(): PublishAtStake | undefined;
  /** One has come to that stage; the returned call says it's over. */
  begin(host: PublishHost): () => void;
};

/** No publish is at stake yet. */
export function createPublishStage(): PublishStage {
  let latest: PublishAtStake | undefined;
  return {
    now: () => latest,
    begin(host) {
      const over = new AbortController();
      const mine: PublishAtStake = { host, over: over.signal };
      latest = mine;
      return () => {
        if (latest === mine) latest = undefined;
        over.abort();
      };
    },
  };
}
