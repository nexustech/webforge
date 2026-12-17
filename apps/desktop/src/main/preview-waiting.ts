/** Who waits for the address of the next page the preview opens, by opening (#1255, #2511). */
export type OpenedWaiters = {
  /** Tells those waiting for `sessionId` the address opened, or `null`; answers `open` with it. */
  opened(sessionId: string, url: string | null): "opened" | "failed";
  /** The address the next open for `sessionId` tells, or `null` if none comes in `timeoutMs`. */
  next(sessionId: string, timeoutMs: number): Promise<string | null>;
};

/** No one waiting yet. */
export function createOpenedWaiters(): OpenedWaiters {
  const waiting = new Set<{
    readonly sessionId: string;
    readonly tell: (url: string | null) => void;
  }>();
  return {
    opened(sessionId, url) {
      for (const waiter of [...waiting]) if (waiter.sessionId === sessionId) waiter.tell(url);
      return url === null ? "failed" : "opened";
    },
    next(sessionId, timeoutMs) {
      return new Promise((resolve) => {
        const waiter = {
          sessionId,
          tell: (url: string | null) => {
            clearTimeout(timer);
            waiting.delete(waiter);
            resolve(url);
          },
        };
        const timer = setTimeout(() => waiter.tell(null), timeoutMs);
        timer.unref?.();
        waiting.add(waiter);
      });
    },
  };
}
