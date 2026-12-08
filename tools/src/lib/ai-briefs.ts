// DG-4's briefs (product/32) and how a site built from one is scored (QS-12), for trial 5.63
// (#2177): made-up businesses, described as a person would type them, and the checks a script can
// make of the exported site. What only a person can judge is asked of them by `ai-briefs score`.
// Imported as `@webforge/tools/lib/ai-briefs`.

import { z } from "zod";

/** A made-up business, and what its site should hold. */
export type Brief = {
  readonly id: string;
  /** What the person types: a few sentences, as someone with no web words would. */
  readonly description: string;
  /** The business's name, which the home page should carry. */
  readonly name: string;
  /** Its phone number, as written in the description. */
  readonly phone: string;
  readonly email: string;
  /** The pages the description asks for, each matched against a page's title or file name. */
  readonly pages: readonly string[];
};

/** The briefs, all made up: no real business, person or number. */
export const BRIEFS: readonly Brief[] = [
  {
    id: "cafe",
    name: "The Little Kettle",
    phone: "01632 960 418",
    email: "hello@littlekettle.example",
    pages: ["Menu", "About", "Contact"],
    description:
      "I run a small café called The Little Kettle on the high street. We do breakfasts, " +
      "homemade cakes and good coffee, open 8 till 4 every day but Monday. I want a site with " +
      "our menu, a bit about us, and how to find us. Phone 01632 960 418, email " +
      "hello@littlekettle.example.",
  },
  {
    id: "plumber",
    name: "Dryden Plumbing",
    phone: "07700 900 263",
    email: "jobs@drydenplumbing.example",
    pages: ["Services", "Areas", "Contact"],
    description:
      "Dryden Plumbing: I'm a one-man plumbing and heating business, gas safe registered, " +
      "covering the town and the villages around it. Boiler services, leaks, bathrooms. I need " +
      "a simple site that says what I do, where I go, and how to call me for a quote. " +
      "07700 900 263, jobs@drydenplumbing.example.",
  },
  {
    id: "consultant",
    name: "Marsh Advisory",
    phone: "020 7946 0381",
    email: "contact@marshadvisory.example",
    pages: ["Services", "About", "Contact"],
    description:
      "Marsh Advisory helps small charities and social enterprises with funding bids and " +
      "planning. I've done it for fifteen years. The site should explain the three things I " +
      "offer, say who I am, and let people get in touch. 020 7946 0381, " +
      "contact@marshadvisory.example. Calm and professional, nothing flashy.",
  },
  {
    id: "hairdresser",
    name: "Snip & Shine",
    phone: "01632 960 772",
    email: "book@snipandshine.example",
    pages: ["Prices", "Team", "Contact"],
    description:
      "We're Snip & Shine, a hair salon with four stylists. Cuts, colour and blow-dries for " +
      "women, men and kids. I want our price list, our team, and a way to book by phone or " +
      "email: 01632 960 772, book@snipandshine.example. Bright and friendly.",
  },
  {
    id: "yoga",
    name: "Still Point Yoga",
    phone: "07700 900 514",
    email: "classes@stillpointyoga.example",
    pages: ["Classes", "Timetable", "Contact"],
    description:
      "I teach yoga as Still Point Yoga: gentle classes for beginners in the church hall, " +
      "Tuesday and Thursday evenings and Saturday mornings. The site needs the classes, the " +
      "timetable and how to sign up. 07700 900 514, classes@stillpointyoga.example.",
  },
  {
    id: "charity",
    name: "Hilltop Food Share",
    phone: "01632 960 155",
    email: "help@hilltopfoodshare.example",
    pages: ["About", "Volunteer", "Donate", "Contact"],
    description:
      "Hilltop Food Share is a small local charity. We collect food that would be thrown away " +
      "and share it every Wednesday and Friday. We need a site that says what we do, asks for " +
      "volunteers and donations, and gives our details: 01632 960 155, " +
      "help@hilltopfoodshare.example.",
  },
];

/** The brief with `id`, or an error naming the ones there are. */
export function briefOf(id: string): Brief {
  const brief = BRIEFS.find((each) => each.id === id);
  if (brief === undefined) {
    throw new Error(`No brief "${id}". The briefs: ${BRIEFS.map((each) => each.id).join(", ")}.`);
  }
  return brief;
}

/** What only a person can judge, asked after each run: about two minutes a brief and path. */
export const PERSON_MARKS = [
  { key: "fits", question: "Does it look like that kind of business?" },
  { key: "suits", question: "Do its colours and pictures suit it?" },
  { key: "publish", question: "Would you publish it as a start?" },
] as const;

/** An exported page: its file name and its text, read in memory and never written anywhere. */
export type ExportedPage = { readonly file: string; readonly html: string };

/** The digits of `text`, so "01632 960 418" matches "01632960418" and "(01632) 960-418". */
const digitsOf = (text: string) => text.replace(/\D/g, "");

/** A page's `<title>`, or "" when it has none. */
function titleOf(html: string): string {
  return /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
}

/** The text of `html`'s body: its head, tags, scripts and styles taken out. */
function textOf(html: string): string {
  return html
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, " ")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** What a script can tell of a brief's exported site: booleans and counts, never its text. */
export type AutoScore = {
  readonly pages: number;
  /** How many of the pages the brief asks for were found, by title or file name. */
  readonly pagesAskedFound: number;
  readonly pagesAsked: number;
  readonly nameOnHome: boolean;
  readonly phoneFound: boolean;
  readonly emailFound: boolean;
};

/** Scores `pages` against `brief`. The home page is `index.html`. */
export function autoScore(brief: Brief, pages: readonly ExportedPage[]): AutoScore {
  const home = pages.find((page) => page.file === "index.html");
  const texts = pages.map((page) => textOf(page.html));
  const phone = digitsOf(brief.phone);
  // The same number written for callers from abroad: +44 in place of its leading 0.
  const abroad = phone.startsWith("0") ? `44${phone.slice(1)}` : phone;
  const found = brief.pages.filter((wanted) => {
    const word = wanted.toLowerCase();
    return pages.some(
      (page) =>
        titleOf(page.html).toLowerCase().includes(word) || page.file.toLowerCase().includes(word),
    );
  });
  return {
    pages: pages.length,
    pagesAskedFound: found.length,
    pagesAsked: brief.pages.length,
    nameOnHome: home !== undefined && textOf(home.html).includes(brief.name),
    phoneFound: texts.some((text) => {
      const digits = digitsOf(text);
      return digits.includes(phone) || digits.includes(abroad);
    }),
    emailFound: texts.join(" ").toLowerCase().includes(brief.email.toLowerCase()),
  };
}

/** Which way the site was built, and the output cap each model call had. */
export const runLabelSchema = z.strictObject({
  brief: z.string().min(1),
  path: z.enum(["assistant", "app"]),
  /** The `max_tokens` each model call was given: 4096 is the assistant's own cap. */
  maxTokens: z.int().positive(),
});
export type RunLabel = z.infer<typeof runLabelSchema>;

/** One brief's score, as `ai-briefs score` appends it to `scores.jsonl`: numbers and marks only. */
export const scoreRowSchema = runLabelSchema.extend({
  kind: z.literal("score"),
  commit: z.string(),
  at: z.string(),
  pages: z.int().nonnegative(),
  pagesAskedFound: z.int().nonnegative(),
  pagesAsked: z.int().nonnegative(),
  nameOnHome: z.boolean(),
  phoneFound: z.boolean(),
  emailFound: z.boolean(),
  /** Site Check's findings by level, as `runSiteCheck` answers; null when it couldn't be asked. */
  siteCheck: z.record(z.string(), z.int().nonnegative()).nullable(),
  /** Requests a page made off the computer, refused, when opened from disk. */
  offComputerRequests: z.int().nonnegative(),
  /** Pages that scroll sideways at a phone's width (390 px). */
  sidewaysAtPhone: z.int().nonnegative(),
  marks: z.record(z.string(), z.boolean()),
});
export type ScoreRow = z.infer<typeof scoreRowSchema>;

const siteCheckSchema = z.object({
  found: z.array(z.object({ level: z.string(), places: z.array(z.unknown()) })),
});

/**
 * Site Check's findings by level (`must`, `should`, `tip`), from `runSiteCheck`'s answer: the JSON
 * of its data, alone or as `data` beside a status. Null when the answer is neither.
 */
export function siteCheckLevels(answer: string): Record<string, number> | null {
  let json: unknown;
  try {
    json = JSON.parse(answer);
  } catch {
    return null;
  }
  const inner =
    typeof json === "object" && json !== null && "data" in json
      ? (json as { data: unknown }).data
      : json;
  const parsed = siteCheckSchema.safeParse(inner);
  if (!parsed.success) return null;
  const levels: Record<string, number> = {};
  for (const rule of parsed.data.found) {
    levels[rule.level] = (levels[rule.level] ?? 0) + rule.places.length;
  }
  return levels;
}

/** A run's first line: which brief, path and cap, the app's commit, and which model where. */
export const runHeaderSchema = runLabelSchema.extend({
  kind: z.literal("run"),
  commit: z.string(),
  at: z.string(),
  model: z.string(),
  /** `local` for a model on the owner's computer, `openrouter` for one paid through it. */
  upstream: z.enum(["local", "openrouter"]),
});
export type RunHeader = z.infer<typeof runHeaderSchema>;

/** How the AI-app path's loop ended, as its last line. */
export const loopLineSchema = z.strictObject({
  kind: z.literal("loop"),
  stop: z.string(),
  modelCalls: z.int().nonnegative(),
  toolCalls: z.int().nonnegative(),
  toolErrors: z.int().nonnegative(),
  ms: z.number().nonnegative(),
});

const callLineSchema = z.object({
  kind: z.literal("call"),
  at: z.string(),
  ms: z.number(),
  promptTokens: z.number().nullable(),
  completionTokens: z.number().nullable(),
  reasoningTokens: z.number().nullable(),
  finishReason: z.string().nullable(),
  toolCalls: z.number(),
  largestToolArgsChars: z.number(),
  costUsd: z.number().nullable(),
  refused: z.string().nullable(),
});

/** One run's numbers, summed from its lines. */
export type RunSummary = RunLabel & {
  readonly model: string;
  readonly upstream: string;
  readonly commit: string;
  readonly calls: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  /** The most tokens one call wrote: what a cap must allow. */
  readonly largestCompletion: number;
  readonly reasoningTokens: number;
  /** Calls cut at their `max_tokens`. */
  readonly cutAtCap: number;
  readonly toolCalls: number;
  readonly largestToolArgsChars: number;
  readonly costUsd: number;
  readonly seconds: number;
  /** The AI-app path's loop's end; for the assistant, as the person read it. */
  readonly stop: string | null;
};

/**
 * From the first call's start to the last one's end, in milliseconds: the assistant's time, not the
 * person's, who sends the brief and says how the reply ended.
 */
function spanOf(calls: readonly { readonly at: string; readonly ms: number }[]): number {
  if (calls.length === 0) return 0;
  const starts = calls.map((call) => Date.parse(call.at));
  const ends = calls.map((call, index) => (starts[index] ?? 0) + call.ms);
  return Math.max(...ends) - Math.min(...starts);
}

/** Sums one run file's lines (JSON Lines: a header, its calls, and for the app path its loop). */
export function summarise(lines: readonly string[]): RunSummary {
  const parsed = lines
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
  const header = runHeaderSchema.parse(parsed[0]);
  const calls = parsed.flatMap((line) => {
    const call = callLineSchema.safeParse(line);
    return call.success && call.data.refused === null ? [call.data] : [];
  });
  const loop = parsed.map((line) => loopLineSchema.safeParse(line)).find((line) => line.success);
  const sum = (pick: (call: (typeof calls)[number]) => number | null) =>
    calls.reduce((total, call) => total + (pick(call) ?? 0), 0);
  return {
    brief: header.brief,
    path: header.path,
    maxTokens: header.maxTokens,
    model: header.model,
    upstream: header.upstream,
    commit: header.commit,
    calls: calls.length,
    promptTokens: sum((call) => call.promptTokens),
    completionTokens: sum((call) => call.completionTokens),
    largestCompletion: Math.max(0, ...calls.map((call) => call.completionTokens ?? 0)),
    reasoningTokens: sum((call) => call.reasoningTokens),
    cutAtCap: calls.filter((call) => call.finishReason === "length").length,
    toolCalls: sum((call) => call.toolCalls),
    largestToolArgsChars: Math.max(0, ...calls.map((call) => call.largestToolArgsChars)),
    costUsd: sum((call) => call.costUsd),
    seconds: header.path === "app" && loop?.data ? loop.data.ms / 1000 : spanOf(calls) / 1000,
    stop: loop?.data?.stop ?? null,
  };
}

/** The rows of `scores.jsonl`, each checked: a row that isn't a score's is an error. */
export function readScores(text: string): ScoreRow[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => scoreRowSchema.parse(JSON.parse(line)));
}
