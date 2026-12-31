import type { SiteDoc } from "@webforge/model";
import {
  type BusinessDraft,
  type BusinessText,
  businessRequest,
  draftExamples,
  draftParts,
  isAsDrafted,
} from "./business-draft.js";
import type { DraftAnswer, DraftAsk } from "./use-draft.js";

/**
 * How far a business's words have got (#3155). The assistant is asked for them in parts, one after
 * another, so what's written is always the first of `texts`: a part that fails, or is stopped,
 * loses none before it.
 */
export type BusinessProgress = {
  /** Every text to write, in the pages' order. */
  readonly texts: readonly BusinessText[];
  /** The same texts in the parts they're asked for in. */
  readonly parts: readonly (readonly BusinessText[])[];
  /** How many of the parts are written. */
  readonly partsWritten: number;
  /** The words written so far, as drafted, with the model's flags and what the person told it. */
  readonly draft: BusinessDraft;
  /** The same words as the person has changed them. */
  readonly words: readonly string[];
};

/** `texts` with none of their words written yet, for a business the person said `told` of. */
export function startProgress(texts: readonly BusinessText[], told: string): BusinessProgress {
  return {
    texts,
    parts: draftParts(texts),
    partsWritten: 0,
    draft: { texts: [], examples: [], told },
    words: [],
  };
}

/** Whether every part is written. */
export const isWritten = ({ parts, partsWritten }: BusinessProgress) =>
  partsWritten >= parts.length;

/** `progress` with the person's `word` for its text `index`. */
export const withWord = (progress: BusinessProgress, index: number, word: string) => ({
  ...progress,
  words: progress.words.with(index, word),
});

/** `progress` with the next part's `answer` after what's written. */
function withPart(progress: BusinessProgress, answer: DraftAnswer): BusinessProgress {
  const { draft, words } = progress;
  return {
    ...progress,
    partsWritten: progress.partsWritten + 1,
    draft: {
      ...draft,
      texts: [...draft.texts, ...answer.texts],
      examples: [
        ...draft.examples,
        ...answer.texts.map((_, index) => answer.examples?.[index] === true),
      ],
    },
    words: [...words, ...answer.texts],
  };
}

/**
 * What to ask for the first part of `progress` that isn't written, and each one after it: with the
 * words written so far as the person has them, and those left as drafted that hold an example.
 * `onPart` has the progress as each part comes.
 */
export function restOf(
  site: () => SiteDoc,
  progress: BusinessProgress,
  onPart: (progress: BusinessProgress) => void,
): DraftAsk | undefined {
  const { texts, draft, words } = progress;
  const part = progress.parts[progress.partsWritten];
  if (part === undefined) return undefined;
  const examples = draftExamples(site(), texts, draft, words);
  const written = words.flatMap((word, index) => {
    const role = texts[index]?.role;
    const text = word.trim();
    // An emptied one keeps the template's words, which aren't this business's.
    if (role === undefined || text === "") return [];
    return [{ role, text, example: examples[index] === true && isAsDrafted(draft, index, word) }];
  });
  return {
    request: businessRequest(site(), draft.told, part, written),
    next: (answer) => {
      const next = withPart(progress, answer);
      onPart(next);
      return restOf(site, next, onPart);
    },
  };
}
