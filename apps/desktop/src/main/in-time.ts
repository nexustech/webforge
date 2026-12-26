/**
 * What `work` gives, or a rejection with `late()` once `ms` have passed. The work itself goes on:
 * its later end, a failure too, is dropped.
 */
export async function inTime<T>(
  ms: number,
  work: Promise<T>,
  late: () => Error = () => new Error("Out of time"),
): Promise<T> {
  const { promise: over, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(late()), ms);
  try {
    return await Promise.race([work, over]);
  } finally {
    clearTimeout(timer);
  }
}
