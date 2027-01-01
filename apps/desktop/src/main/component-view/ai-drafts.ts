import type { ComponentDraft, ComponentProblem } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";

/** What the check said of code that passed it. */
export type PassedDraft = {
  readonly draft: ComponentDraft;
  readonly warnings: readonly ComponentProblem[];
};

/**
 * What decides which code nobody has kept may be drawn for its owner to look at (C12, #2170): its
 * very text, by its SHA-256, came in an AI's request to this window **and** passed the check, both
 * since its site was opened. Neither alone is enough: what was refused came in a request too, and a
 * file's code passes the check. Nothing the window or a site's file says adds to it.
 *
 * In memory only, and no trust: it's read by `components:draw-draft` alone.
 */
export type AiDrafts = {
  /** An AI sent `source` as a component's code. */
  sent(source: string): void;
  /** How what passes from now is noted: nothing is, once {@link clear} has run. */
  opening(): (passed: PassedDraft) => void;
  /** What's known of `source`, if it may be drawn. */
  of(source: string): PassedDraft | undefined;
  /** The site closed, or its page went: none of it may be drawn any more. */
  clear(): void;
};

/** See {@link AiDrafts}. */
export function createAiDrafts(): AiDrafts {
  const nothing = () => ({ sent: new Set<string>(), passed: new Map<string, PassedDraft>() });
  let known = nothing();
  return {
    sent: (source) => {
      known.sent.add(sha256(source));
    },
    opening: () => {
      const { passed } = known;
      return (draft) => {
        passed.set(sha256(draft.draft.source), draft);
      };
    },
    of: (source) => {
      const key = sha256(source);
      return known.sent.has(key) ? known.passed.get(key) : undefined;
    },
    clear: () => {
      known = nothing();
    },
  };
}
