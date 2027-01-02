import type { createFlushOnClose } from "./flush-on-close.js";

/**
 * A close's own steps, for a test that doesn't look at them: nothing to stop first, no Recent picture, nothing after the
 * window has gone, and unsaved changes let go, no publish under way. The app always gives them all (`app.ts`), so they
 * aren't optional (anti-pattern 34).
 */
export const UNWATCHED_CLOSE_STEPS = {
  beforeSave: () => undefined,
  beforeClose: async () => undefined,
  question: {
    ask: async ({ unsaved }) => new Set(unsaved ? (["unsaved"] as const) : []),
    systemEnding: () => undefined,
  },
  onKept: () => undefined,
  onClosed: () => undefined,
} satisfies Omit<Parameters<typeof createFlushOnClose>[0], "timeoutMs">;
