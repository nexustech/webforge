import { sharedPlaceSchema } from "@webforge/model";
import { z } from "zod";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { sessionIdSchema } from "./project.js";

/**
 * The `assistant` domain (6.9a–c, ADR 0026 §7): the contract between main, which runs the
 * assistant, and its panel. A change to it needs a note to the panel's stream.
 */

/**
 * The version of the app's consent wording (ADR 0026 §4): a change to the facts raises it. 2: the
 * code of the site's own sections and elements is sent too (#2171).
 */
export const ASSISTANT_CONSENT_VERSION = 2;

/** The monthly limit's bounds, and its default, in US dollars (AIA-8). */
const MONTHLY_LIMIT_MIN_USD = 1;
const MONTHLY_LIMIT_MAX_USD = 1000;
export const MONTHLY_LIMIT_DEFAULT_USD = 5;

/** The longest message the person can send. */
const MESSAGE_MAX_CHARS = 8000;

const baseUrlSchema = z
  .string()
  .max(2000)
  .refine((value) => URL.canParse(value) && /^https?:$/.test(new URL(value).protocol), {
    message: "A server's address starts with http:// or https://.",
  });

/**
 * A server's address as people are shown it: its host and port (`192.168.1.101:1234`), never
 * `http://` or a path (UI rules §8.3). One that won't parse is shown whole, so no other matches it.
 */
export function serverHost(baseUrl: string): string {
  return URL.canParse(baseUrl) ? new URL(baseUrl).host : baseUrl;
}

/** Where requests go (§2). Never a key: only whether there is one. */
const providerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("openrouter"), signedIn: z.boolean() }),
  z.strictObject({
    kind: z.enum(["ollama", "lmstudio"]),
    baseUrl: baseUrlSchema,
    /**
     * Whether its address is on this computer or the local network, by main's test (#2650): a
     * server that didn't answer is then to be checked there, not the internet (#2652).
     */
    onLocalNetwork: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("server"),
    baseUrl: baseUrlSchema,
    hasKey: z.boolean(),
    /** As for Ollama and LM Studio. */
    onLocalNetwork: z.boolean(),
  }),
  /** Chosen in a newer version, and unknown to this one (6.37a): off until another is chosen. */
  z.strictObject({ kind: z.literal("newer-version") }),
]);

/**
 * Whether requests leave this computer: the consent's wording, and whether a site is asked.
 * `newer-version` is somewhere only a newer version knows (6.37a): nothing is sent there.
 */
const reachSchema = z.enum(["this-computer", "openrouter", "server", "newer-version"]);

/**
 * A model's price per token, in US dollars, as OpenRouter lists it: what the cost of a model call
 * cut part-way is estimated from, when OpenRouter can't say what it billed (#2670).
 */
export const modelPricesSchema = z.strictObject({
  prompt: z.number().nonnegative(),
  completion: z.number().nonnegative(),
});

/** See {@link modelPricesSchema}. */
export type ModelPrices = z.infer<typeof modelPricesSchema>;

/** A model the person can choose (§2). */
export const assistantModelSchema = z.strictObject({
  /** As the provider names it: `anthropic/claude-sonnet-4.5`. */
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  /** Who made it: "Anthropic"; null for a local model. */
  maker: z.string().min(1).max(100).nullable(),
  /** On Webforge's tested list. */
  tested: z.boolean(),
  /** Has a zero-data-retention endpoint (OpenRouter only). */
  zdr: z.boolean(),
  /** The rough cost of a typical reply, in US dollars; null when unpriced. */
  perReplyUsd: z.number().nonnegative().nullable(),
  /** Over the price threshold: asks once before it's chosen. */
  pricey: z.boolean(),
  /** Its price per token (OpenRouter only); absent for an unpriced model. */
  pricesUsd: modelPricesSchema.exactOptional(),
});

/** See {@link assistantModelSchema}. */
export type AssistantModel = z.infer<typeof assistantModelSchema>;

const monthSchema = z.strictObject({
  spentUsd: z.number().nonnegative(),
  limitUsd: z.number().min(MONTHLY_LIMIT_MIN_USD).max(MONTHLY_LIMIT_MAX_USD),
});

/** The assistant as the panel and Settings show it. */
const statusSchema = z.strictObject({
  /** The app's consent given and not turned off. */
  enabled: z.boolean(),
  /** The app consent's wording the person agreed to; null before they have. */
  consentVersion: z.int().positive().nullable(),
  /**
   * Where the consent was given for (ADR 0026 §4): its wording depends on it. A change of provider
   * that this doesn't cover leaves `enabled` false until the person agrees again.
   */
  consentReach: z
    .strictObject({ reach: reachSchema, host: z.string().min(1).max(300).optional() })
    .nullable(),
  provider: providerSchema,
  reach: reachSchema,
  model: assistantModelSchema.nullable(),
  month: monthSchema.extend({
    /** The 80% warning has been given this month. */
    warned: z.boolean(),
    /** The limit is reached: nothing is sent until next month or a higher limit. */
    reached: z.boolean(),
  }),
  /** AIA-5's setting: always false, and not shown, until 6.9b stages commands (ADR 0026 §7). */
  reviewBeforeApplying: z.boolean(),
  /** Advanced: models that may keep requests (§2); false by default. */
  allowRetainingModels: z.boolean(),
  /**
   * A key *Turn off* couldn't delete is still on this computer (#2755): Settings says so each time
   * it's opened, on or off, until it's gone, replaced, or its provider is turned on again.
   */
  keyNotDeleted: z.boolean(),
});

/** See {@link statusSchema}. */
export type AssistantStatus = z.infer<typeof statusSchema>;

/** The choice of OpenRouter, and of another server with its address. */
const openRouterSchema = z.strictObject({ kind: z.literal("openrouter") });
const serverSchema = z.strictObject({ kind: z.literal("server"), baseUrl: baseUrlSchema });

/** What Settings changes; what's left out stays as it is. */
const settingsSchema = z.strictObject({
  provider: z
    .discriminatedUnion("kind", [
      openRouterSchema,
      z.strictObject({ kind: z.enum(["ollama", "lmstudio"]), baseUrl: baseUrlSchema.optional() }),
      serverSchema,
    ])
    .optional(),
  modelId: assistantModelSchema.shape.id.optional(),
  monthlyLimitUsd: z.number().min(MONTHLY_LIMIT_MIN_USD).max(MONTHLY_LIMIT_MAX_USD).optional(),
  reviewBeforeApplying: z.boolean().optional(),
  allowRetainingModels: z.boolean().optional(),
});

/**
 * What the person had selected when they sent the message (§6): the page shown, and the element's
 * id where the commands find it, on that page or at `location`.
 */
const contextSchema = z.strictObject({
  pageId: z.string().min(1).max(100).optional(),
  location: sharedPlaceSchema.optional(),
  nodeId: z.string().min(1).max(100).optional(),
});

/** See {@link contextSchema}. */
export type MessageContext = z.infer<typeof contextSchema>;

const signInResultSchema = z.strictObject({
  status: z.enum([
    "signed-in",
    "cancelled",
    "timed-out",
    "refused",
    "keychain-unavailable",
    "offline",
    /** A key for a server over plain `http:` that isn't on this computer: never kept (#976). */
    "insecure-server",
    /** A key for a provider that isn't the one chosen any more: never kept (#3135). */
    "provider-changed",
    "failed",
  ]),
});

/** How a sign-in came out. */
export type SignInResult = z.infer<typeof signInResultSchema>;

/**
 * Which provider a key was typed for (#3135): its kind, with its address if it has one, as another
 * provider may have none either.
 */
const keyForSchema = z.discriminatedUnion("kind", [openRouterSchema, serverSchema]);

/** See {@link keyForSchema}. */
export type KeyFor = z.infer<typeof keyForSchema>;

/** GitHub's code to type (6.37b), and when it ends (ms since 1970); or why there's none. */
const gitHubCodeResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("waiting"),
    code: z.string().min(1).max(20),
    endsAt: z.number(),
  }),
  z.strictObject({ status: z.enum(["cancelled", "offline", "failed", "not-offered"]) }),
]);

/** See {@link gitHubCodeResultSchema}. */
export type GitHubCodeResult = z.infer<typeof gitHubCodeResultSchema>;

/** How signing in to GitHub came out: `not-offered` while Copilot isn't. */
const gitHubSignedInResultSchema = z.strictObject({
  status: z.enum([...signInResultSchema.shape.status.options, "not-offered"]),
});

/** See {@link gitHubSignedInResultSchema}. */
export type GitHubSignedInResult = z.infer<typeof gitHubSignedInResultSchema>;

/** Why a message wasn't sent, or a reply stopped early. The panel words each with `t()`. */
export const ASSISTANT_ERRORS = [
  /** The app's or this site's yes is missing (§4). */
  "consent-needed",
  "not-signed-in",
  "no-model",
  /** The month's limit (§5). */
  "limit-reached",
  /** A reply is already under way for this site. */
  "busy",
  /** The session isn't the site open in the window. */
  "no-site",
  /** The provider couldn't be reached. */
  "offline",
  /** The provider refused the key (revoked?): sign in again. */
  "unauthorized",
  /** OpenRouter's 402: the account has run out. */
  "no-credit",
  "rate-limited",
  /** The model, or a ZDR endpoint for it, isn't there now. */
  "model-unavailable",
  /** Any other refusal or malformed answer from the provider. */
  "provider-error",
  /**
   * A key would go over plain `http:` to a server that isn't on this computer, where it and the
   * site's text could be read on the way: nothing is sent (#976).
   */
  "insecure-server",
  "failed",
] as const;

const errorSchema = z.enum(ASSISTANT_ERRORS);

/** One of {@link ASSISTANT_ERRORS}. */
export type AssistantErrorCode = z.infer<typeof errorSchema>;

/** A reply's id, which every event of the reply names. */
const replyIdSchema = z.uuid();

const sendResultSchema = z.union([
  z.strictObject({ status: z.literal("sending"), replyId: replyIdSchema }),
  z.strictObject({ status: errorSchema }),
]);

/** The most models a list has. */
export const MODELS_MAX = 1000;

const modelsResultSchema = z.union([
  z.strictObject({
    status: z.literal("ok"),
    models: z.array(assistantModelSchema).max(MODELS_MAX),
  }),
  z.strictObject({ status: errorSchema }),
]);

/** A tool's name, as 4.9's tool layer names it. */
const toolSchema = z.string().regex(/^[a-zA-Z]{1,64}$/);

/** A tool call's id within its reply. */
const callIdSchema = z.string().min(1).max(100);

/** The most answers a question offers, and the most questions one reply asks (5.16, OL-1). */
export const QUESTION_ANSWERS_MAX = 4;
export const QUESTIONS_MAX = 3;

/** The longest question, answer offered and note (5.16). */
export const QUESTION_MAX_CHARS = 500;
export const ANSWER_MAX_CHARS = 200;
export const NOTE_MAX_CHARS = 1000;

/**
 * A question the assistant asks the person in its reply (5.16, OL-1), when the request is too vague
 * to act on well: the answers it offers, the one it recommends first. The reply waits for the answer.
 */
const questionSchema = z.strictObject({
  /** The tool call that asked it, which the answer names. */
  callId: callIdSchema,
  question: z.string().min(1).max(QUESTION_MAX_CHARS),
  answers: z.array(z.string().min(1).max(ANSWER_MAX_CHARS)).min(1).max(QUESTION_ANSWERS_MAX),
});

/** See {@link questionSchema}. */
export type ReplyQuestion = z.infer<typeof questionSchema>;

/** The person's answer to a question: one offered, or what they typed instead, and a note. */
const questionAnswerSchema = z.strictObject({
  answer: z.string().trim().min(1).max(MESSAGE_MAX_CHARS),
  note: z.string().trim().min(1).max(NOTE_MAX_CHARS).optional(),
});

/** See {@link questionAnswerSchema}. */
export type QuestionAnswer = z.infer<typeof questionAnswerSchema>;

/** The most "what next" suggestions a reply offers, and the longest one (5.17, OL-2). */
export const SUGGESTIONS_MAX = 3;
export const SUGGESTION_MAX_CHARS = 80;

/**
 * What the person might ask next, after a reply that changed the site (5.17, OL-2): short requests
 * the assistant's tools can carry out, each sent as the person's next message when tapped.
 */
const suggestionsSchema = z
  .array(z.string().trim().min(1).max(SUGGESTION_MAX_CHARS))
  .max(SUGGESTIONS_MAX);

/** A change one tool call made: one undo step (§1). */
const stepSchema = z.strictObject({
  /** The `HistoryManager` entry, for *Undo these changes*. */
  entryId: z.string().min(1).max(100),
  /** "AI (Assistant): Edited Hero text". */
  label: z.string().min(1).max(300),
  /** Where it changed the site, for the review card to show on the canvas; none if site-wide. */
  target: z
    .strictObject({
      pageId: z.string().min(1).max(100),
      nodeId: z.string().min(1).max(100).optional(),
    })
    .optional(),
  /** The type of the site's own component it made or changed the code of (#2169). */
  component: z.string().min(1).max(100).optional(),
});

/** See {@link stepSchema}. */
export type ReplyStep = z.infer<typeof stepSchema>;

/**
 * A change the reply holds for the person to apply (6.9e, _Review before applying_): what it would
 * do, and where. Nothing in the site has changed, so it has no undo step yet.
 */
const heldSchema = stepSchema.omit({ entryId: true });

/** See {@link heldSchema}. */
export type HeldChange = z.infer<typeof heldSchema>;

/** The most changes one reply holds: its tool calls' cap. */
const HELD_MAX = 25;

/** A link to another website the reply added or changed, by its host as a browser reads it (S18). */
const linkSchema = z.strictObject({
  host: z.string().min(1).max(300),
  href: z.string().min(1).max(2000),
});

/** See {@link linkSchema}. */
export type ReplyLink = z.infer<typeof linkSchema>;

/** Why a reply ended. */
const stopSchema = z.enum([
  "end",
  "stopped",
  "tool-cap",
  "model-call-cap",
  "max-tokens",
  // The same, part way through a component's code (#2169): nothing of it was used.
  "code-too-long",
  "limit-reached",
]);

/** See {@link stopSchema}. */
export type ReplyStop = z.infer<typeof stopSchema>;

/** One exchange of the conversation, as `conversation()` gives it back. */
const turnSchema = z.strictObject({
  replyId: replyIdSchema,
  /** What the person sent. */
  message: z.string().max(MESSAGE_MAX_CHARS),
  /** The reply's text so far: whole once it has ended. */
  reply: z.string(),
  state: z.enum(["replying", "done", "failed"]),
  stop: stopSchema.optional(),
  error: errorSchema.optional(),
  costUsd: z.number().nonnegative().nullable(),
  steps: z.array(stepSchema),
  links: z.array(linkSchema),
  /**
   * The safety version this reply saved before its first change (S20): on the conversation's
   * first turn that changed something, for a panel opened again to point *Open Version History* at.
   */
  safetyVersion: z
    .strictObject({ versionId: z.string().min(1).max(100), label: z.string().min(1).max(300) })
    .optional(),
  /** The changes it holds, with _Review before applying_ on, until applied or discarded. */
  held: z.array(heldSchema).max(HELD_MAX).optional(),
  /** The questions it asked the person (5.16), each with their answer once given. */
  questions: z
    .array(questionSchema.extend({ answer: questionAnswerSchema.optional() }))
    .max(QUESTIONS_MAX)
    .optional(),
  /** What the person might ask next (5.17), after a reply that changed the site. */
  suggestions: suggestionsSchema.optional(),
});

/** See {@link turnSchema}. */
export type ConversationTurn = z.infer<typeof turnSchema>;

/** The longest piece of the site's text a draft takes, and the longest page it reads. */
export const DRAFT_TEXT_MAX = 4000;
const DRAFT_PAGE_MAX = 8000;

/** The longest draft main gives back: twice the longest text a rewrite takes. */
export const DRAFT_RESULT_MAX = 2 * DRAFT_TEXT_MAX;

/** The most texts one part of a business draft rewrites (QS-7, #3155). */
export const DRAFT_TEXTS_MAX = 40;

/** The most texts already written that a business draft's later part is told of (#3155). */
export const DRAFT_WRITTEN_MAX = 200;

/** The site's language, as Site Settings holds it (`en-GB`): what a draft is written in. */
const languageSchema = z
  .string()
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/)
  .max(35);

/**
 * What a draft is of (#873): the site's text it needs and nothing more (§6), for main to word the
 * request. Main holds the prompts; the renderer names only the kind.
 */
const draftRequestSchema = z.discriminatedUnion("kind", [
  /** The selected text, rewritten as asked, in its own language (G25a). */
  z.strictObject({
    kind: z.literal("rewrite"),
    how: z.enum(["friendlier", "shorter", "grammar"]),
    text: z.string().trim().min(1).max(DRAFT_TEXT_MAX),
  }),
  /** A page's description for search results and shares, from its title and text (G25b). */
  z.strictObject({
    kind: z.literal("description"),
    language: languageSchema,
    site: z.string().max(200),
    page: z.strictObject({
      title: z.string().max(200),
      text: z.string().trim().min(1).max(DRAFT_PAGE_MAX),
    }),
  }),
  /**
   * An image's alt text, from its file's name and the text near it (G25b): never the image
   * itself, as no Media file is ever sent (§6).
   */
  z.strictObject({
    kind: z.literal("alt"),
    language: languageSchema,
    fileName: z.string().min(1).max(300),
    page: z.string().max(200),
    nearby: z.string().max(DRAFT_TEXT_MAX),
  }),
  /**
   * A template page's texts rewritten for the business the quick start describes (QS-7): each
   * text's role ("Hero heading") and its sample, answered in the same order. A page's texts come in
   * parts (#3155), each later one with what's `written` so far, so the facts and prices agree.
   */
  z.strictObject({
    kind: z.literal("business"),
    language: languageSchema,
    business: z.strictObject({
      name: z.string().trim().min(1).max(200),
      type: z.string().max(100),
      about: z.string().trim().min(1).max(DRAFT_TEXT_MAX),
    }),
    written: z
      .array(
        z.strictObject({
          role: z.string().min(1).max(100),
          text: z.string().max(DRAFT_RESULT_MAX),
          /** Whether it holds an example for a fact the person didn't give (#1228). */
          example: z.literal(true).optional(),
        }),
      )
      .max(DRAFT_WRITTEN_MAX)
      .optional(),
    texts: z
      .array(
        z.strictObject({
          role: z.string().min(1).max(100),
          sample: z.string().max(DRAFT_TEXT_MAX),
        }),
      )
      .min(1)
      .max(DRAFT_TEXTS_MAX),
  }),
]);

/** See {@link draftRequestSchema}. */
export type DraftRequest = z.infer<typeof draftRequestSchema>;

/**
 * A draft: one text, or a business draft's one per text asked, in order, with its cost. Nothing in
 * the site has changed: the renderer shows it for review, and keeps it as one undo step.
 */
const draftResultSchema = z.union([
  z.strictObject({
    status: z.literal("ok"),
    texts: z.array(z.string().max(DRAFT_RESULT_MAX)).min(1).max(DRAFT_TEXTS_MAX),
    /** For each text, whether the model flagged it as holding an example (#1228, WN-3). */
    examples: z.array(z.boolean()).max(DRAFT_TEXTS_MAX).optional(),
    costUsd: z.number().nonnegative().nullable(),
  }),
  z.strictObject({ status: errorSchema }),
]);

/** A draft's id, the renderer's for each it asks for: what Cancel names (#2660). */
const draftIdSchema = z.uuid();

/** See {@link draftResultSchema}. */
export type DraftResult = z.infer<typeof draftResultSchema>;

/**
 * What main tells the panel (ADR 0026 §7), in order per reply. A reply's events name its site's
 * session; `limit` and `status` are the app's, and name none. `reply-done` or `reply-failed` closes
 * every reply `reply-started` began; nothing more comes for it.
 */
const eventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("reply-started"),
    replyId: replyIdSchema,
    model: z.string().max(200),
  }),
  /** Streamed text: plain text with limited Markdown; no images or HTML (AIA-9). */
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("text"),
    replyId: replyIdSchema,
    delta: z.string(),
  }),
  /** A tool call starting (`running`), or how it came out. Read calls carry no step. */
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("tool"),
    replyId: replyIdSchema,
    callId: callIdSchema,
    tool: toolSchema,
    state: z.enum(["running", "done", "refused", "declined", "busy", "invalid", "failed"]),
    step: stepSchema.optional(),
  }),
  /**
   * The reply asks the person a question (5.16, OL-1) and waits for the answer (`answer`), which
   * continues it. Typing a message counts as one; Stop ends the reply as it does now.
   */
  questionSchema.extend({
    session: sessionIdSchema,
    type: z.literal("question"),
    replyId: replyIdSchema,
  }),
  /** The first change of a conversation saved a version first (S20). */
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("safety-version"),
    replyId: replyIdSchema,
    versionId: z.string().min(1).max(100),
    label: z.string().min(1).max(300),
  }),
  /** The reply has ended: its cost, the month's total, and the review card's content. */
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("reply-done"),
    replyId: replyIdSchema,
    stop: stopSchema,
    costUsd: z.number().nonnegative().nullable(),
    month: monthSchema,
    steps: z.array(stepSchema),
    links: z.array(linkSchema),
    /** The changes it holds for the person to apply (6.9e); none when they apply at once. */
    held: z.array(heldSchema).max(HELD_MAX).optional(),
    /** What the person might ask next (5.17): none unless the reply changed the site. */
    suggestions: suggestionsSchema.optional(),
  }),
  /**
   * A reply's held changes, applied (each now a step) or discarded (6.9e). Applied ones the site
   * no longer allows, such as an element since deleted, are `refused`.
   */
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("held"),
    replyId: replyIdSchema,
    state: z.enum(["applied", "discarded"]),
    steps: z.array(stepSchema),
    refused: z.array(heldSchema).max(HELD_MAX),
  }),
  z.strictObject({
    session: sessionIdSchema,
    type: z.literal("reply-failed"),
    replyId: replyIdSchema,
    error: errorSchema,
    steps: z.array(stepSchema),
  }),
  /**
   * The month's total crossed 80%, or reached the limit (§5): once each a month. The app's, not a
   * site's: it names no session.
   */
  z.strictObject({
    type: z.literal("limit"),
    level: z.enum(["warning", "reached"]),
    month: monthSchema,
  }),
  /** The status changed in main: sign-in, Turn off, settings, a new month. The app's: no session. */
  z.strictObject({ type: z.literal("status"), status: statusSchema }),
]);

/** See {@link eventSchema}. */
export type AssistantEvent = z.infer<typeof eventSchema>;

/** IPC channels of the `assistant` domain (`assistant:*`). Each one's arguments are checked. */
export const assistantChannels = {
  status: {
    channel: "assistant:status",
    request: z.tuple([]),
    response: statusSchema,
  },
  /** The app's consent at the wording `version` shown; `false` is *Turn off*, which deletes the key. */
  setEnabled: {
    channel: "assistant:set-enabled",
    request: z.tuple([z.boolean(), z.int().positive()]),
    response: statusSchema,
  },
  /** Tries again to delete the keys *Turn off* couldn't, and no other (#2755). */
  deleteKeysLeft: {
    channel: "assistant:delete-keys-left",
    request: z.tuple([]),
    response: statusSchema,
  },
  update: {
    channel: "assistant:update",
    request: z.tuple([settingsSchema]),
    response: statusSchema,
  },
  /** OpenRouter sign-in (§3): `browser`, its callback; `code`, a code OpenRouter shows to paste. */
  signIn: {
    channel: "assistant:sign-in",
    request: z.tuple([z.enum(["browser", "code"])]),
    response: signInResultSchema,
  },
  /** The code the person pasted, after a `code` sign-in. */
  finishSignIn: {
    channel: "assistant:finish-sign-in",
    request: z.tuple([z.string().trim().min(1).max(500)]),
    response: signInResultSchema,
  },
  /**
   * Signing in to GitHub for a Copilot subscription (6.37b): a code for the person to type at
   * GitHub. It comes as the answer, never as an event, so it can't show in a later opening.
   */
  gitHubCode: {
    channel: "assistant:github-code",
    request: z.tuple([]),
    response: gitHubCodeResultSchema,
  },
  /** Answers once the sign-in whose code was given last has ended, either way. */
  gitHubSignedIn: {
    channel: "assistant:github-signed-in",
    request: z.tuple([]),
    response: gitHubSignedInResultSchema,
  },
  /** Deletes the GitHub sign-in from this computer; the permission itself is removed at GitHub. */
  gitHubSignOut: {
    channel: "assistant:github-sign-out",
    request: z.tuple([]),
    response: z.strictObject({ status: z.enum(["signed-out", "failed", "not-offered"]) }),
  },
  /** Stops a sign-in waiting for its callback or code: OpenRouter's or GitHub's. */
  cancelSignIn: {
    channel: "assistant:cancel-sign-in",
    request: z.tuple([]),
    response: z.null(),
  },
  /**
   * A key pasted for OpenRouter (in Advanced) or for another server, with which of them it was
   * typed for: checked with one request first, and sent nowhere once another is chosen (#3135).
   */
  setKey: {
    channel: "assistant:set-key",
    request: z.tuple([z.string().trim().min(1).max(500), keyForSchema]),
    response: signInResultSchema,
  },
  models: {
    channel: "assistant:models",
    request: z.tuple([]),
    response: modelsResultSchema,
  },
  /** This site's consent (§4); `asked` is false until the person has answered. */
  siteConsent: {
    channel: "assistant:site-consent",
    request: z.tuple([sessionIdSchema]),
    response: z.strictObject({ asked: z.boolean(), allowed: z.boolean() }),
  },
  setSiteConsent: {
    channel: "assistant:set-site-consent",
    request: z.tuple([sessionIdSchema, z.boolean()]),
    response: z.null(),
  },
  /** Sends a message in the site's conversation; the reply comes as events with its `replyId`. */
  send: {
    channel: "assistant:send",
    request: z.tuple([
      sessionIdSchema,
      z.string().trim().min(1).max(MESSAGE_MAX_CHARS),
      contextSchema,
    ]),
    response: sendResultSchema,
  },
  /**
   * A one-off draft of the site's text (#873), outside the conversation and with no tools: main
   * makes one model call and answers with the text, after the same checks as `send`, and adds its
   * cost to the month's. It changes nothing in the site: the renderer keeps it, once the person
   * has reviewed it, as one undo step.
   */
  draft: {
    channel: "assistant:draft",
    request: z.tuple([sessionIdSchema, draftRequestSchema, draftIdSchema]),
    response: draftResultSchema,
  },
  /**
   * Cancels the draft with this id (#2660): main stops waiting for it at once, and the site may
   * have another. A draft that has answered, or another site's, is left alone.
   */
  cancelDraft: {
    channel: "assistant:cancel-draft",
    request: z.tuple([sessionIdSchema, draftIdSchema]),
    response: z.null(),
  },
  /** Stops the reply: no further model or tool call. Changes made stay, and stay undoable. */
  stop: {
    channel: "assistant:stop",
    request: z.tuple([replyIdSchema]),
    response: z.null(),
  },
  /** Forgets the site's conversation (*New conversation*). */
  newConversation: {
    channel: "assistant:new-conversation",
    request: z.tuple([sessionIdSchema]),
    response: z.null(),
  },
  /**
   * Opens a link from a reply in the person's browser, once they've clicked it: its address as the
   * reply wrote it (the Markdown token's `href`). Main opens only a web address that reply holds,
   * in its own copy of the conversation.
   */
  openLink: {
    channel: "assistant:open-link",
    request: z.tuple([sessionIdSchema, replyIdSchema, z.string().min(1).max(2000)]),
    response: z.strictObject({ status: z.enum(["opened", "refused", "failed"]) }),
  },
  /**
   * Applies a reply's held changes (6.9e): each as the undo step it would have been, asking the
   * person where it would. The outcome comes as a `held` event too. `nothing-held` if the reply
   * holds none, `busy` while a reply or another apply is under way.
   */
  applyHeld: {
    channel: "assistant:apply-held",
    request: z.tuple([sessionIdSchema, replyIdSchema]),
    response: z.strictObject({ status: z.enum(["applied", "nothing-held", "busy", "no-site"]) }),
  },
  /**
   * The person's answer to the question `callId` that reply `replyId` asked and waits on (5.16):
   * `not-asked` when it isn't waiting on that one, as once it has stopped.
   */
  answer: {
    channel: "assistant:answer",
    request: z.tuple([sessionIdSchema, replyIdSchema, callIdSchema, questionAnswerSchema]),
    response: z.strictObject({ status: z.enum(["answered", "not-asked"]) }),
  },
  /** Discards a reply's held changes (6.9e): the site stays as it is. */
  discardHeld: {
    channel: "assistant:discard-held",
    request: z.tuple([sessionIdSchema, replyIdSchema]),
    response: z.null(),
  },
  /** The site's conversation so far, for a panel opened again. */
  conversation: {
    channel: "assistant:conversation",
    request: z.tuple([sessionIdSchema]),
    response: z.array(turnSchema).max(500),
  },
} as const;

/** Messages the main process sends the editor window. Its preload checks each one's arguments. */
export const assistantEvents = {
  event: { channel: "assistant:event", args: z.tuple([eventSchema]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.assistant` (ADR 0026 §7). One method for each of its calls (#1987). */
export type AssistantApi = DomainApi<
  typeof assistantChannels,
  {
    /** Calls `listener` with each event main pushes. Returns a stop function. */
    readonly onEvent: (listener: (event: AssistantEvent) => void) => () => void;
  }
>;
