import { EXAMPLES_RULE, VOICE_GUIDANCE } from "@webforge/commands";
import { PAGE_DESCRIPTION_MAX } from "@webforge/model";
import { z } from "zod";
import { DRAFT_RESULT_MAX, type DraftRequest } from "../../shared/ipc/assistant.js";
import type { ChatRequest } from "./chat-client.js";
import { labelledSiteText, SITE_TEXT_RULE } from "./site-text.js";

/**
 * The drafts' prompts and how their answers are read (#873): G25a's rewrite, G25b's description
 * and alt text, and QS-7's copy for a business. The prompts live here in main, never in the
 * renderer; the site's text goes only in the user's message, labelled (AIA-9).
 */

/** The longest alt text a draft gives: a sentence or two, as screen readers read it. */
const ALT_MAX = 250;

/** What every draft's system text ends with: the answer's form, then the site text's rule. */
const PLAIN_ANSWER =
  "Answer with the new text only: no quotation marks around it, no notes, no Markdown, no HTML.";

type RewriteHow = Extract<DraftRequest, { kind: "rewrite" }>["how"];

const HOW: Record<RewriteHow, string> = {
  friendlier: "rewrite the text to sound friendlier and warmer, keeping its meaning.",
  shorter:
    "rewrite the text to be noticeably shorter, keeping what matters and the text's own tone.",
  grammar:
    "correct the text's spelling, grammar and punctuation only. Change nothing else, and give it back unchanged if nothing needs correcting.",
};

/**
 * A rewrite's rule for facts, whichever it is. Not `EXAMPLES_RULE`, which has a model write an
 * example and flag it: a rewrite answers in plain text, with nowhere to put a flag. Correcting
 * grammar isn't told to change no name, as a name may be misspelt.
 */
const factsRule = (how: RewriteHow) =>
  `Add no fact, name, number or claim that isn't in the text${how === "grammar" ? "" : ", and change none that you keep"}.`;

/**
 * Whether each draft is told how the site's words should sound (NV-2): those that write words are.
 * Correcting grammar changes nothing else, and alt text describes an image. A new kind of draft, or
 * of rewrite, has to say.
 */
const TAKES_VOICE: Record<Exclude<DraftRequest["kind"], "rewrite"> | RewriteHow, boolean> = {
  friendlier: true,
  shorter: true,
  grammar: false,
  description: true,
  alt: false,
  business: true,
};

/**
 * What a later part of a business draft is told of the texts already written (#3155). The texts to
 * write come last in the message, as a model is likeliest to answer with what it read last.
 */
const WRITTEN_RULE =
  "The message also has the texts already written for this website: keep to their names, prices, times and other facts, and don't answer with those texts again. If you repeat a detail from one marked as an example, mark yours as an example too. ";

/** The system text for `request`: its task, how its words should sound, the answer's form and the site text's rule. */
function instructionsFor(request: DraftRequest): string {
  const language =
    "language" in request ? ` Write in the language tagged ${request.language}.` : "";
  // On lines of its own, as a list. In a rewrite the task comes after it, so the tone asked for wins.
  const voice = TAKES_VOICE[request.kind === "rewrite" ? request.how : request.kind]
    ? `\n${VOICE_GUIDANCE}\n`
    : " ";
  switch (request.kind) {
    case "rewrite":
      return `You help a small business owner with the words on their website.${voice}Your task: ${HOW[request.how]} ${factsRule(request.how)} Keep the text's language, its paragraphs, with a blank line between them, and the line breaks inside them. Put no bullets, dashes or numbers in front of them. ${PLAIN_ANSWER} ${SITE_TEXT_RULE}`;
    case "description":
      return `You write the description a search engine shows under a web page's title. Write one for the page in the message: one or two plain sentences, at most 155 characters, saying what a visitor finds there.${language}${voice}${PLAIN_ANSWER} ${SITE_TEXT_RULE}`;
    case "alt":
      return `You write alt text, which describes an image for people who can't see it. You can't see the image: write it from its file's name and the text near it, describing what it most likely shows, in at most 125 characters. Don't start with "Image of" or "Picture of".${language}${voice}${PLAIN_ANSWER} ${SITE_TEXT_RULE}`;
    case "business":
      return `You write the words of a small business's new website, from what the owner says about it. The message has the business, and a page's texts in order, each with its role and the template's sample. Write each text afresh for this business, in the sample's role and at about its length. ${request.written === undefined ? "" : WRITTEN_RULE}${EXAMPLES_RULE}${language}${voice}Answer with a JSON array of ${request.texts.length} items, one for each text in order, and nothing else: each the text as a string, or, for a text that holds an example, {"text": "…", "example": true}. In the texts, use no Markdown and no HTML; separate paragraphs with a blank line. ${SITE_TEXT_RULE}`;
  }
}

/** The site's text the request carries, labelled, for the user's message. */
function dataFor(request: DraftRequest): Readonly<Record<string, unknown>> {
  switch (request.kind) {
    case "rewrite":
      return { text: request.text };
    case "description":
      return { site: request.site, page: request.page };
    case "alt":
      return { imageFileName: request.fileName, page: request.page, nearbyText: request.nearby };
    case "business":
      return {
        business: request.business,
        ...(request.written === undefined ? {} : { alreadyWritten: request.written }),
        texts: request.texts,
      };
  }
}

/**
 * The most tokens a draft's answer may use. Generous even for a short answer: a reasoning model
 * spends some of them thinking first, and the answer is fitted to its limit afterwards.
 */
const MAX_TOKENS: Record<DraftRequest["kind"], number> = {
  rewrite: 4096,
  description: 1024,
  alt: 1024,
  business: 4096,
};

/**
 * How long a draft from a server on the internet, or through Copilot, may take in all. One on this
 * computer or the local network has no such limit (#2660): it has its endpoint's `firstChunkMs` to
 * start, then the stall rule, as a reply has; a long draft from a slow model can take many minutes,
 * and Cancel ends it.
 */
export const DRAFT_TIMEOUT_MS = 120_000;

/** What a draft starts from, for an engine to send as its model takes it. */
export const draftOpening = (request: DraftRequest) => ({
  system: instructionsFor(request),
  message: labelledSiteText(dataFor(request)),
  maxTokens: MAX_TOKENS[request.kind],
});

/** The model call for `request`, with no tools: a draft never changes the site. */
export function draftChat(
  request: DraftRequest,
  model: string,
  signal: AbortSignal,
): ChatRequest & { readonly signal: AbortSignal } {
  const { system, message, maxTokens } = draftOpening(request);
  return {
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: message },
    ],
    maxTokens,
    signal,
  };
}

/** A Markdown code fence around the whole answer, as models add one unasked. */
const FENCED = /^```[a-z]*\s*\n([\s\S]*?)\n\s*```$/i;

/** Each opening quotation mark a model may put around its answer, and its closing one. */
const QUOTE_PAIRS: Readonly<Record<string, string>> = { '"': '"', "“": "”", "'": "'", "‘": "’" };

/** `text` without a fence or quotation marks around it, and without spaces at its ends. */
function unwrapped(text: string): string {
  const answer = text.trim();
  const inside = (FENCED.exec(answer)?.[1] ?? answer).trim();
  const open = inside.charAt(0);
  const close = QUOTE_PAIRS[open];
  const middle = inside.slice(1, -1);
  // Only a pair around the whole of it: "a" and "b" keeps its marks, as does 'We're open'.
  const quoted =
    inside.length >= 2 &&
    close !== undefined &&
    inside.endsWith(close) &&
    !middle.includes(open) &&
    !middle.includes(close);
  return quoted ? middle.trim() : inside;
}

/**
 * `text` cut to `max` characters at the last space before it, for an answer that ran over what
 * it was asked for: the person reviews it before it's kept.
 */
function fitted(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : cut).trimEnd();
}

/** The most one draft's text may be, by its kind. */
const TEXT_MAX: Record<DraftRequest["kind"], number> = {
  rewrite: DRAFT_RESULT_MAX,
  description: PAGE_DESCRIPTION_MAX,
  alt: ALT_MAX,
  business: DRAFT_RESULT_MAX,
};

/** A business draft's answer: one for each text asked, as a string or flagged as an example. */
const textsSchema = z.array(
  z.union([z.string(), z.strictObject({ text: z.string(), example: z.boolean().optional() })]),
);

/** A draft's texts, and for each whether the model flagged it as holding an example (#1228). */
export type ReadDraft = { readonly texts: string[]; readonly examples: boolean[] };

/** The model's answer to `request` as its texts (see {@link readDraft}). */
export const draftTexts = (request: DraftRequest, answer: string): string[] | undefined =>
  readDraft(request, answer)?.texts;

/**
 * The model's answer to `request` as the draft's texts: one, or a business draft's one per text
 * asked, each fitted to its kind's limit, with whether the model flagged it as holding an example.
 * Undefined for an answer that isn't one: empty, or a business draft's that isn't an array of as
 * many texts.
 */
export function readDraft(request: DraftRequest, answer: string): ReadDraft | undefined {
  const max = TEXT_MAX[request.kind];
  if (request.kind !== "business") {
    const text = fitted(unwrapped(answer), max);
    return text === "" ? undefined : { texts: [text], examples: [false] };
  }
  let json: unknown;
  try {
    json = JSON.parse(unwrapped(answer));
  } catch {
    return undefined;
  }
  const texts = textsSchema.safeParse(json);
  if (!texts.success || texts.data.length !== request.texts.length) return undefined;
  return {
    texts: texts.data.map((each) =>
      fitted((typeof each === "string" ? each : each.text).trim(), max),
    ),
    examples: texts.data.map((each) => typeof each !== "string" && each.example === true),
  };
}
