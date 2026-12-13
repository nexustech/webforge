import type { createFlushOnClose } from "./flush-on-close.js";

/**
 * A close's own steps, for a test that doesn't look at them: no Recent picture, nothing after the
 * window has gone. The app always gives both (`app.ts`), so they aren't optional (anti-pattern 34).
 */
export const UNWATCHED_CLOSE_STEPS = {
  beforeClose: async () => undefined,
  onClosed: () => undefined,
} satisfies Omit<Parameters<typeof createFlushOnClose>[0], "timeoutMs">;
