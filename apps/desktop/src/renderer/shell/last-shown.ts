import { useState } from "react";

/**
 * `now`, or what it last was once it's `null`: what a dialog showed, which stays as it fades out.
 * `null` until there is something.
 */
export function useLastShown<T>(now: T | null): T | null {
  const [last, setLast] = useState(now);
  if (now !== null && now !== last) setLast(now);
  return now ?? last;
}
