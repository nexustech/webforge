import {
  BUSINESS_TYPES,
  COMPONENT_PROBLEMS_MAX,
  SITE_NAME_MAX,
  siteSettingsSchema,
} from "@webforge/model";
import { businessDetailsSchema, TEMPLATE_IDS } from "@webforge/templates";
import { themeContrastSchema } from "@webforge/themes";
import { z } from "zod";
import type { IpcEvent } from "../ipc-event.js";
import { sessionIdSchema } from "./project.js";

/** A query's or command's name: `outline`, `addNode`. Which ones exist, the renderer checks. */
const nameSchema = z.string().regex(/^[a-zA-Z]{1,64}$/);

/**
 * How long an AI app's request waits on the person before answering `waiting` with an id to ask
 * about later: a change's question (#1364), a brief (#778) and a request for Media (#1252). Well
 * under the 60 s an MCP client waits by default, so a client that gives up sooner still learns the
 * id (#1384). The tools' descriptions and the help page say "about 25 seconds".
 */
export const ANSWER_WITHIN_MS = 25_000;

/** The most an AI app's request may carry as JSON: well over any command's input (S21). */
export const AI_INPUT_MAX_CHARS = 256_000;

/** Whether `input` fits in {@link AI_INPUT_MAX_CHARS} as JSON; a value JSON can't hold doesn't. */
const fitsAsJson = (input: unknown) => {
  try {
    return (JSON.stringify(input) ?? "").length <= AI_INPUT_MAX_CHARS;
  } catch {
    return false;
  }
};

/** A request's input: whatever its query or command takes, which the renderer checks. */
const inputSchema = z.unknown().refine(fitsAsJson, {
  message: `A request's input can be at most ${AI_INPUT_MAX_CHARS} characters as JSON.`,
});

/**
 * The tools whose input is a component's code (C10, #2169), and those an AI reads before it writes
 * any: what writing code is told by, in the limits on tries and on how long one answer may be.
 */
export const CODE_TOOLS: readonly string[] = ["createComponent", "changeComponent"];
export const BEFORE_CODE_TOOLS: readonly string[] = ["componentGuide", "componentCode"];

/** The in-app assistant's app id in the tool layer (6.9b): paired apps' are random UUIDs. */
export const ASSISTANT_APP_ID = "assistant";

/**
 * The app id of a program that reaches the MCP server without a listed app's address or extension
 * (AIA-19): *Unlisted AI app*. Its commands always ask, and it can't be let work without asking.
 */
export const UNLISTED_APP_ID = "unlisted";

/**
 * The query main asks the window for a resource an AI app reads (AIB-1, #2158), `{ uri }` its
 * input: the catalogue as the open site has it. Not a tool: only the server's resource handler
 * sends it, and the window answers it from the command layer's `resource`.
 */
export const RESOURCE_QUERY = "readResource";

/** {@link RESOURCE_QUERY}'s input. */
export const resourceQueryInputSchema = z.strictObject({ uri: z.string().min(1).max(200) });

/**
 * The assistant's reply whose changes are held (6.9e, _Review before applying_): its requests go
 * to a draft of the site in the window, never to the site. Only the assistant's server sets it.
 */
const stageSchema = z.uuid();

/** The most details a command says the person told the assistant, and the longest one (#3075). */
export const TOLD_MAX = 2000;
export const TOLD_KEY_MAX = 300;

/**
 * The details the person told the assistant in the conversation (#3075), as the keys the check for
 * made-up details compares ("amount:850.00"): never their messages. Only the assistant's server sets
 * it. None is ever logged or stored, nor said in why a request was refused.
 */
const toldSchema = z.array(z.string().min(1).max(TOLD_KEY_MAX)).max(TOLD_MAX);

/**
 * What an AI app asks of the open site (F-AI-1, 4.8): a query that reads it, or a command that
 * changes it, on behalf of the app the person paired (4.9). Main checks it and forwards it (S21);
 * the renderer runs it.
 */
export const aiRequestSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("query"),
    name: nameSchema,
    input: inputSchema,
    stage: stageSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("command"),
    name: nameSchema,
    input: inputSchema,
    /** The app's name, as the person gave it when pairing: "AI (‹app›): …" in Undo History. */
    app: z.string().min(1).max(80),
    /** A paired app's id (5.35): its question can offer to let it work without asking. */
    appId: z.uuid().optional(),
    /**
     * The person lets the app work without asking (5.35, UA-2), as main keeps it: a change that only
     * reaches every page is made unasked.
     */
    unasked: z.literal(true).optional(),
    stage: stageSchema.optional(),
    told: toldSchema.optional(),
  }),
]);

/** See {@link aiRequestSchema}. */
export type AiRequest = z.infer<typeof aiRequestSchema>;

/**
 * What came of a request: a query's data, a command done as one undo step, or why nothing changed.
 * `not-found` also answers when no site is open.
 */
const aiResponseSchema = z.union([
  z.strictObject({ status: z.literal("done"), data: z.unknown() }),
  z.strictObject({
    status: z.literal("done"),
    label: z.string().min(1),
    id: z.string().min(1).optional(),
    /** Which version of a component's code it wrote (#3203), for the AI's next change of it. */
    codeVersion: z.string().min(1).max(64).optional(),
    /** Its undo step and what it changed: the assistant's alone (6.9b), never an AI app's. */
    entryId: z.string().min(1).max(200).optional(),
    target: z
      .strictObject({
        pageId: z.string().min(1).max(200),
        nodeId: z.string().min(1).max(200).optional(),
      })
      .optional(),
    /** What the app should tell the person, or ask them: a picture's cleared alt text (#1371). */
    // As long as a request may be: a plan's note names each element whose alt text went.
    note: z.string().min(1).max(AI_INPUT_MAX_CHARS).optional(),
    /** What a theme change leaves hard to read, and the shades that read (AS-6). */
    contrast: themeContrastSchema.optional(),
  }),
  z.strictObject({
    status: z.enum(["invalid", "not-found", "refused", "busy", "declined"]),
    message: z.string(),
    /**
     * What the check found wrong with the code it was given (#2169): only such a refusal has any, and
     * three in a row are the most an AI gets.
     */
    problems: z
      .array(
        z.strictObject({
          problem: z.string().min(1),
          lines: z.array(z.int().positive()).min(1).readonly().optional(),
          textFromTheCode: z.string().optional(),
        }),
      )
      .min(1)
      .max(COMPONENT_PROBLEMS_MAX)
      .readonly()
      .optional(),
  }),
  /**
   * What the person is still deciding, by its id, for the app to ask about later: a brief they're
   * checking (4.12a), main's own answer, which `briefStatus` tells; or a request for files they're
   * choosing (#1252), the window's, which `mediaStatus` tells; or a change whose question they're
   * answering (#1364), main's bridge's, which `changeStatus` tells.
   */
  z.strictObject({
    status: z.literal("waiting"),
    data: z.union([
      z.strictObject({ briefId: z.int().positive() }),
      z.strictObject({ requestId: z.int().positive() }),
      z.strictObject({ changeId: z.int().positive() }),
    ]),
    message: z.string(),
  }),
]);

/** See {@link aiResponseSchema}. */
export type AiResponse = z.infer<typeof aiResponseSchema>;

/** A request's id, which its answer names. */
const requestIdSchema = z.int().positive();

/**
 * A site an AI app describes (4.12a, AIB-5): the quick start's answers, which Webforge opens the
 * quick start with for the person to check and create, or not. The type is the one answer it
 * needs; the rest is the quick start's to fill in as it would (QS-6).
 */
export const siteBriefSchema = z.strictObject({
  /** The business type, the quick start's first answer: `food`, `trades`… */
  businessType: z.enum(BUSINESS_TYPES),
  /** Its kind for search engines, one of the type's (`AutoRepair` for a garage). */
  businessKind: siteSettingsSchema.shape.general.shape.businessKind,
  name: z.string().trim().min(1).max(SITE_NAME_MAX),
  /** *What you do*: one line, Site Settings' description. */
  whatYouDo: businessDetailsSchema.shape.description,
  /**
   * The site's first style brief (AS-1, #2773), in the person's words: shown on the step the quick
   * start opens on, for them to change or clear. None is made up when it's left out.
   */
  styleBrief: siteSettingsSchema.shape.general.shape.styleBrief,
  /** One of the type's templates; its first when left out. */
  template: z.enum(TEMPLATE_IDS).optional(),
  /** A theme preset; the template's when left out. */
  theme: z.string().min(1).max(40).optional(),
  /** A brand colour (`#c62828`), or a curated theme's palette by its preset: the theme's own when left out. */
  colours: z
    .union([
      z.strictObject({ colour: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
      z.strictObject({ palette: z.string().min(1).max(40) }),
    ])
    .optional(),
  /** The template's pages to leave out, by id: never its home page. */
  leaveOut: z.array(z.string().min(1).max(100)).max(100).optional(),
  /** The type's page recipes to add, by id. */
  recipes: z.array(z.string().min(1).max(100)).max(50).optional(),
  phone: businessDetailsSchema.shape.phone,
  email: businessDetailsSchema.shape.email,
  address: businessDetailsSchema.shape.address,
  openingHours: businessDetailsSchema.shape.openingHours,
  webAddress: businessDetailsSchema.shape.webAddress,
});

/** See {@link siteBriefSchema}. */
export type SiteBrief = z.infer<typeof siteBriefSchema>;

/**
 * What became of a brief in the window: the person created the site (`saved`: it isn't open, as
 * they then kept working on the open one, #2751), or closed the quick start;
 * or the window refused it (Content mode) or had a New Site or quick start of the person's open.
 */
const BRIEF_OUTCOMES = ["created", "saved", "declined", "refused", "busy"] as const;

/** One of {@link BRIEF_OUTCOMES}. */
export type BriefOutcome = (typeof BRIEF_OUTCOMES)[number];

/**
 * The calls `window.webforge.ai`'s hand-written methods make (`ai:*`, #1987): its answers to main's
 * requests and briefs, never calls of the renderer's own, so they're `internalChannels`' and not
 * methods of the API. Each one's arguments are checked.
 */
export const aiInternalChannels = {
  /** The renderer's answer to the `ai:request` sent with this id. */
  answer: {
    channel: "ai:answer",
    request: z.tuple([requestIdSchema, aiResponseSchema]),
    response: z.null(),
  },
  /**
   * The `ai:request` sent with this id now waits on the person's answer to a question (5.34,
   * UA-1): it has no time limit from here, as walking away is no refusal.
   */
  asking: {
    channel: "ai:asking",
    request: z.tuple([requestIdSchema]),
    response: z.null(),
  },
  /**
   * Whether the window answers AI apps' requests for the site opened as `sessionId`: it does while
   * that site is open in it (#663). Main sends none once another site has opened, or while the
   * window reloads.
   */
  listening: {
    channel: "ai:listening",
    request: z.tuple([sessionIdSchema, z.boolean()]),
    response: z.null(),
  },
  /**
   * What became of the brief sent with this id (4.12a): sent before the window starts over with a
   * site it created, so it arrives.
   */
  briefAnswer: {
    channel: "ai:brief-answer",
    request: z.tuple([requestIdSchema, z.enum(BRIEF_OUTCOMES)]),
    response: z.null(),
  },
} as const;

/** Messages the main process sends to the renderer in the `ai` domain. */
export const aiEvents = {
  /** An AI app's request, with an id; the renderer answers with `ai:answer` and that id. */
  request: { channel: "ai:request", args: z.tuple([requestIdSchema, aiRequestSchema]) },
  /**
   * Its asker gave up on request `id` (an app's cancel, the assistant's Stop, 6.9b): a question
   * the window is asking for it closes unanswered, which is no decline (5.34). One already
   * answered is untouched.
   */
  cancel: { channel: "ai:cancel", args: z.tuple([requestIdSchema]) },
  /** An AI app's brief (4.12a): the window opens the quick start with it, filled in. */
  brief: { channel: "ai:brief", args: z.tuple([requestIdSchema, siteBriefSchema]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.ai`. */
export interface AiApi {
  /**
   * Answers AI apps' requests with `answer` until the returned function is called; meanwhile the
   * main process knows a site is open to ask. `asking` tells main a request now waits on the
   * person's answer, with no time limit (5.34).
   */
  onRequest(
    sessionId: string,
    answer: (
      request: AiRequest,
      onCancel: (cancelled: () => void) => void,
      asking: () => void,
    ) => Promise<AiResponse>,
  ): () => void;
  /**
   * Calls `open` with each AI app's brief (4.12a) until the returned function is called: the window
   * shows the quick start filled in, and tells main what became of it with `answer`, which it waits
   * for before starting over with a new site.
   */
  onBrief(
    open: (brief: SiteBrief, answer: (outcome: BriefOutcome) => Promise<void>) => void,
  ): () => void;
}
