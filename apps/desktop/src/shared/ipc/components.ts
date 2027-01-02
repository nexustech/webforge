import {
  COMPONENT_PROBLEMS_MAX,
  COMPONENT_SOURCE_MAX,
  componentDescriptorSchema,
  componentProblemSchema,
  componentVerdictSchema,
} from "@webforge/model";
import { z } from "zod";
import { VIEW_ANSWER_MAX, VIEW_FAILURES } from "../component-view-protocol.js";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { sessionIdSchema, siteFailure } from "./project.js";
import { operationIdSchema } from "./site.js";

/** What a draw needs of one of the site's own components: nothing that says which it is. */
const drawnComponentSchema = z.strictObject({
  source: z.string().max(COMPONENT_SOURCE_MAX),
  contract: z.int().positive(),
  descriptor: componentDescriptorSchema,
});

/** See {@link drawnComponentSchema}. */
export type DrawnComponent = z.infer<typeof drawnComponentSchema>;

const drawResultSchema = z.discriminatedUnion("status", [
  /** Its HTML, as its code wrote it: whoever shows it cleans it first (ADR 0028 point 7). */
  z.strictObject({ status: z.literal("drawn"), html: z.string().max(VIEW_ANSWER_MAX) }),
  /** Its code isn't trusted on this computer, so none of it was compiled or run. */
  z.strictObject({ status: z.literal("untrusted") }),
  siteFailure(
    // It was written for a newer Webforge.
    "newer",
    // What its source says of itself isn't what the site keeps of it, or isn't allowed.
    "definition",
    // Its source was refused.
    "compile",
    ...VIEW_FAILURES,
    // Its view was ended for something that isn't known to be its doing, or its source ran out of
    // time or memory for the first time, as on a slow computer: worth asking again.
    "stopped",
    // It hung, crashed or broke a view that has held no other, or filled its memory, or its source
    // ran out of time or memory twice as it compiled: it isn't drawn again until its source changes,
    // its site closes, or an export or a publish gives it one more try.
    "failing",
    // The compiler or the view couldn't start: worth asking again a minute later.
    "start",
    // The site or the window closed first.
    "closed",
    "unknown",
  ),
]);

/** See {@link drawResultSchema}. */
export type DrawResult = z.infer<typeof drawResultSchema>;

/** Why a component has no drawing. */
export type DrawFailure = Extract<DrawResult, { status: "failed" }>["reason"];

/**
 * What checking a component's source gives (C8, #2166): the verdict, or why there's none, which is
 * never the component's doing, so it's worth asking again: `start`, what compiles or runs it
 * couldn't start; `closed`, the site or the window closed first.
 */
const checkResultSchema = z.discriminatedUnion("status", [
  componentVerdictSchema,
  /**
   * Its code was read and its types checked, and none of it ran (`types: "only"`): what was found,
   * which is no verdict, as the rest is checked only by running it.
   */
  z.strictObject({
    status: z.literal("read"),
    problems: z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX).readonly(),
    types: z.literal("unchecked").optional(),
  }),
  siteFailure("start", "closed", "unknown"),
]);

/**
 * Whether a check has the component's types checked too, by TypeScript (#2167), which is for whoever
 * writes its code: with the rest (`with-check`), or alone (`only`), for code that mustn't run until
 * its owner says so. Its answer then has them in the one list, or says they couldn't be checked.
 */
const typesAskedSchema = z.enum(["with-check", "only"]);

/** See {@link typesAskedSchema}. */
export type TypesAsked = z.infer<typeof typesAskedSchema>;

/** See {@link checkResultSchema}. */
export type CheckResult = z.infer<typeof checkResultSchema>;

/**
 * What drawing an AI's component before its code is kept gives (C12, #2170): its drawing, or why
 * there's none, and what its check warned of. `untrusted` where no AI wrote that very code in this
 * opening of the site, or it didn't pass the check.
 */
const draftDrawnSchema = z.strictObject({
  drawing: drawResultSchema,
  warnings: z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX).readonly(),
});

/** See {@link draftDrawnSchema}. */
export type DraftDrawn = z.infer<typeof draftDrawnSchema>;

/**
 * The endings a component's file may have (C7, #2165): `.txt` too, as code pasted from a chat into
 * a plain text editor is saved as `price-card.tsx.txt`.
 */
export const COMPONENT_FILE_EXTENSIONS = ["tsx", "txt"] as const;

/** The longest a chosen file's name is given, in characters. */
export const COMPONENT_FILE_NAME_MAX = 260;

/**
 * What choosing a component's file gave (C7, #2165): its name and its text, never where it is;
 * nothing, as the dialog was cancelled; or why it can't be a component, found by reading it alone:
 * - `kind`: another ending, or no ordinary file;
 * - `too-large`: longer than a component's source may be;
 * - `not-text`, `empty`, and `unreadable`, for one that couldn't be opened.
 */
const chosenComponentFileSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("chosen"),
    name: z.string().min(1).max(COMPONENT_FILE_NAME_MAX),
    source: z.string().min(1).max(COMPONENT_SOURCE_MAX),
  }),
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({
    status: z.literal("refused"),
    name: z.string().max(COMPONENT_FILE_NAME_MAX),
    reason: z.enum(["kind", "too-large", "not-text", "empty", "unreadable"]),
  }),
  siteFailure("unknown"),
]);

/** See {@link chosenComponentFileSchema}. */
export type ChosenComponentFile = z.infer<typeof chosenComponentFileSchema>;

/** IPC channels of the `components` domain (`components:*`, 6.23). Each one's arguments are checked. */
export const componentsChannels = {
  /**
   * Draws one of the open site's own components with a placed element's values, in the hidden view
   * (ADR 0028), if its code is trusted on this computer.
   */
  draw: {
    channel: "components:draw",
    request: z.tuple([sessionIdSchema, drawnComponentSchema, z.record(z.string(), z.unknown())]),
    response: drawResultSchema,
  },
  /**
   * Checks the source of a component that isn't in the site yet, or is about to change there
   * (ADR 0028 point 8). It reads the code, then runs it once in a sealed view of its own, though
   * nobody has confirmed it: ask only for a file just picked, or code just written, or for its
   * `types` alone, which runs nothing. Passing is no trust. A source over the limit is refused, saying so, like any other. The operation's id is what
   * `cancelCheck` ends it by.
   */
  check: {
    channel: "components:check",
    request: z.tuple([sessionIdSchema, operationIdSchema, z.string(), typesAskedSchema.optional()]),
    response: checkResultSchema,
  },
  /**
   * The code view opened, or closed: what checks types starts, so the first check doesn't wait for
   * it, or ends (#2167).
   */
  codeView: {
    channel: "components:code-view",
    request: z.tuple([sessionIdSchema, z.enum(["opened", "closed"])]),
    response: z.null(),
  },
  /**
   * Draws a component an AI wrote, with an element's values, for its owner to look at before they keep
   * its code (C12, #2170): in a hidden view of its own, ended after it. It takes the code alone: main
   * knows which an AI wrote here and passed the check, what it says of itself and what was warned of.
   * Any other code isn't run. Nothing is trusted by it. `cancelCheck` ends it by the operation's id.
   */
  drawDraft: {
    channel: "components:draw-draft",
    request: z.tuple([
      sessionIdSchema,
      operationIdSchema,
      z.string().max(COMPONENT_SOURCE_MAX),
      z.record(z.string(), z.unknown()),
    ]),
    response: draftDrawnSchema,
  },
  /**
   * Ends the check, or the draw of a draft, asked for by this operation's id, and no other (#3157): it
   * answers `closed`, and the next one starts. Nothing happens for one that has ended.
   */
  cancelCheck: {
    channel: "components:cancel-check",
    request: z.tuple([operationIdSchema]),
    response: z.null(),
  },
  /**
   * *Add from a File…*: the person chooses a component's file in the system's dialog, and main reads
   * its text (C7, #2165). Nothing of it is compiled or run: `check` does that, asked for next.
   */
  chooseFile: {
    channel: "components:choose-file",
    request: z.tuple([sessionIdSchema]),
    response: chosenComponentFileSchema,
  },
} as const;

/** Messages the main process sends to the renderer in the `components` domain. */
export const componentsEvents = {
  /**
   * Some of what was answered before no longer holds: another component broke the view it was drawn
   * in, or one said to be `failing` no longer is.
   */
  spoiled: { channel: "components:spoiled", args: z.tuple([]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.components`: draws the site's own components (6.23), and checks a new one (C8). One method for each of its calls (#1987). */
export type ComponentsApi = DomainApi<
  typeof componentsChannels,
  {
    /** Calls `listener` each time some of what was answered no longer holds. Returns a stop function. */
    readonly onSpoiled: (listener: () => void) => () => void;
  }
>;
