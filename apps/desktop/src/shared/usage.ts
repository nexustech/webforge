import { z } from "zod";
import { COMMAND_FAMILIES, COMMAND_IDS, type CommandId, commandFamilyOf } from "./command-ids.js";
import { FILE_REFUSALS } from "./file-refusals.js";

// The usage summary's names that both processes know (5.40, BD-1, research/product/22 §4): the
// commands counted, the quick start's steps, and what the editor tells main it did. The summary
// holds numbers, times and names from fixed lists only, so nothing a person typed can reach it.

/**
 * Commands the summary doesn't count (BD-1). It counts every command, a new one as soon as it's in
 * `COMMAND_IDS`, so none can be missed; these few were never counted. Adding one here, or counting
 * one of these, is the product owner's decision, as `main/usage/usage-commands.test.ts` says.
 */
export const UNCOUNTED: ReadonlySet<CommandId> = new Set<CommandId>([
  // Opens a folder of the app's own: nothing about how the editor is used.
  COMMAND_IDS.openCrashReports,
  // The Stylesheet panel's own buttons, in Advanced mode: its opening is counted (`site.stylesheet`).
  COMMAND_IDS.stylesheetTarget,
  COMMAND_IDS.stylesheetMoveLook,
]);

/** Every command the summary counts, by id (BD-1): a fixed list, each once (Open Recent is both). */
export const USAGE_COMMANDS: readonly string[] = [
  ...new Set<string>([
    ...Object.values(COMMAND_IDS).filter((id) => !UNCOUNTED.has(id)),
    ...COMMAND_FAMILIES,
  ]),
];

const COUNTED = new Set(USAGE_COMMANDS);

/**
 * The name `id`, a command the person ran, is counted under: itself, or its family's name for an
 * id made from something else. None for a command the summary doesn't list.
 */
export function usageCommandOf(id: string): string | undefined {
  return COUNTED.has(id) ? id : commandFamilyOf(id);
}

// What main counts by these names (main/usage/usage.ts), here so Help › Diagnostics… can word each one
// (#1447): written once, for both processes.

/** How a new site was made: empty, from a template, through the quick start, or from a brief. */
export const SITE_STARTS = ["blank", "template", "quickStart", "brief"] as const;

/** Where a site was published to: Netlify, or by file transfer with its protocol. */
export const HOST_KINDS = ["netlify", "ftps", "ftp", "sftp"] as const;

/** What an AI app's request came to (`AiResponse`'s statuses). */
export const AI_OUTCOMES = [
  "done",
  "invalid",
  "not-found",
  "refused",
  "busy",
  "declined",
  "waiting",
] as const;

/** What became of one of the Assistant's tool calls. */
export const ASSISTANT_TOOL_STATES = [
  "done",
  "refused",
  "declined",
  "busy",
  "invalid",
  "failed",
] as const;

/** Why adding files to Media left one out, or failed. */
export const FILE_FAILURES = [...FILE_REFUSALS, "no-site", "read-only", "unknown"] as const;

/** The quick start's steps, in order (QS-1). */
export const QUICK_START_STEPS = ["business", "look", "pages", "details"] as const;

/** The most tour steps the summary counts the tour being closed at. */
export const TOUR_STEPS_MAX = 20;

/** A component's type, as the catalogue names it (`Hero`); main counts only the catalogue's. */
const componentTypeSchema = z.string().regex(/^[A-Z][A-Za-z0-9]{0,63}$/);

/** A Site Check rule's id (`alt-text`); main counts only its rules'. */
const ruleIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

/**
 * What the editor did that the usage summary counts (BD-1), sent to main with `app:record-usage`.
 * Names only from fixed lists or shaped like one, and main counts a name only if its own list has
 * it: never a site's words, names or addresses.
 */
export const editorUsageSchema = z.discriminatedUnion("kind", [
  /** A command run, by the name {@link usageCommandOf} gives it. */
  z.strictObject({
    kind: z.literal("command"),
    id: z.enum(USAGE_COMMANDS as [string, ...string[]]),
  }),
  /**
   * A section or element added, by its type; a shared section's copy as `shared`, and one of the
   * site's own as `custom`, whichever it is: which one is the person's content (#2165).
   */
  z.strictObject({
    kind: z.literal("added"),
    type: z.union([componentTypeSchema, z.enum(["shared", "custom"])]),
  }),
  /** Site Check run, and each rule that found something, by its level. */
  z.strictObject({
    kind: z.literal("siteCheck"),
    found: z
      .array(
        z.strictObject({
          rule: ruleIdSchema,
          level: z.enum(["must", "should", "tip"]),
        }),
      )
      .max(500),
  }),
  /** The quick start ended: a site made, or put away, at a step. */
  z.strictObject({
    kind: z.literal("quickStart"),
    outcome: z.enum(["created", "cancelled"]),
    step: z.enum(QUICK_START_STEPS),
  }),
  /** The tour taken, its offer turned down, finished, or closed at a step (0 is the first). */
  z.strictObject({
    kind: z.literal("tour"),
    outcome: z.enum(["taken", "declined", "finished", "closed"]),
    step: z
      .int()
      .min(0)
      .max(TOUR_STEPS_MAX - 1)
      .optional(),
  }),
]);

/** What the editor did that the usage summary counts. */
export type EditorUsage = z.infer<typeof editorUsageSchema>;
