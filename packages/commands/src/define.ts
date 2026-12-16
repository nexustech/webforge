import type { SiteDoc } from "@webforge/model";
import { z } from "zod";
import { APP_PARSE } from "./app-errors.js";
import {
  type Failure,
  invalid,
  type Plan,
  type PlanContext,
  type PlanSummary,
  type QueryFailure,
  UNPUBLISHED,
} from "./plan.js";

declare const CHECKED: unique symbol;

/**
 * An input a command's or query's own schema has checked (#1990): only its `check` makes one, so
 * its `plan`, `summarize` or `read` never sees input that wasn't checked, and a plan's step is
 * checked once, its defaults filled in once, for both.
 */
export type Checked = { readonly [CHECKED]: true };

/** What every command and query has: its description and input, which AI apps' tools list. */
type Described<I extends z.ZodType> = {
  /** What it does, as AI apps read it in its tool's description. */
  readonly description: string;
  /** What it takes: checked with {@link APP_PARSE}, and its tool's input schema. */
  readonly input: I;
};

/** A command as it's written: its `plan` and `summarize` take what its own schema gives. */
type CommandSpec<I extends z.ZodType> = Described<I> & {
  /**
   * Whether main saves a version before it runs (S20). Left out, it does; a plan doesn't, as the
   * person's Allow saves one (S26).
   */
  readonly savesVersionFirst?: boolean;
  /**
   * What its planned change adds to a plan's summary (#981): a command without one can't be
   * written, so a new command is named in a plan's question from the start.
   */
  readonly summarize: (summary: PlanSummary, site: SiteDoc, input: z.output<I>) => void;
  /** The one undo step it makes of `input` against `site`, or why it can't. */
  readonly plan: (site: SiteDoc, input: z.output<I>, context: PlanContext) => Plan | Failure;
};

/**
 * A command as the command layer runs it, whatever it takes (F-AI-1): `check` its input, then
 * `plan` and `summarize` with what that gives.
 */
export type CommandDef = Described<z.ZodType> & {
  readonly savesVersionFirst?: boolean;
  /** `raw` checked against the command's schema, its defaults filled in, or why it's invalid. */
  readonly check: (raw: unknown) => Checked | Failure;
  readonly summarize: (summary: PlanSummary, site: SiteDoc, input: Checked) => void;
  readonly plan: (site: SiteDoc, input: Checked, context?: PlanContext) => Plan | Failure;
};

/** A query as it's written: its `read` takes what its own schema gives. */
type QuerySpec<I extends z.ZodType> = Described<I> & {
  /** What it reads of `site`, or why there's nothing to give. */
  readonly read: (site: SiteDoc, input: z.output<I>) => { readonly data: unknown } | QueryFailure;
};

/** A query as the command layer runs it, whatever it takes (F-AI-1). */
export type QueryDef = Described<z.ZodType> & {
  readonly check: (raw: unknown) => Checked | Failure;
  readonly read: (site: SiteDoc, input: Checked) => { readonly data: unknown } | QueryFailure;
};

/** `schema`'s check of an app's input: what it gives, or why it's invalid, in zod's words. */
function checkWith(schema: z.ZodType): (raw: unknown) => Checked | Failure {
  return (raw) => {
    const parsed = schema.safeParse(raw, APP_PARSE);
    // Only `check` brands an input: the one place the brand is given.
    return parsed.success ? (parsed.data as Checked) : invalid(z.prettifyError(parsed.error));
  };
}

/**
 * A command AI apps can run (F-AI-1, #1990): its `plan` and `summarize` typed by its own input
 * schema's output, as `defineComponent` types a component's fields, so a field the schema lacks
 * doesn't compile. Its input is checked once, by `check`, and the rest take what that gives.
 */
export function defineCommand<I extends z.ZodType>(spec: CommandSpec<I>): CommandDef {
  // What `check` gives is what `spec.input` gave: the brand only says it was checked.
  const typed = (input: Checked) => input as unknown as z.output<I>;
  return {
    description: spec.description,
    input: spec.input,
    ...(spec.savesVersionFirst === undefined ? {} : { savesVersionFirst: spec.savesVersionFirst }),
    check: checkWith(spec.input),
    summarize: (summary, site, input) => spec.summarize(summary, site, typed(input)),
    plan: (site, input, context = UNPUBLISHED) => spec.plan(site, typed(input), context),
  };
}

/** A query AI apps can make (F-AI-1, #1990): its `read` typed by its own input schema's output. */
export function defineQuery<I extends z.ZodType>(spec: QuerySpec<I>): QueryDef {
  return {
    description: spec.description,
    input: spec.input,
    check: checkWith(spec.input),
    read: (site, input) => spec.read(site, input as unknown as z.output<I>),
  };
}
