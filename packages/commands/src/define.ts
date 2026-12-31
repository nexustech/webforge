import type { SiteDoc } from "@webforge/model";
import type { z } from "zod";
import { APP_PARSE } from "./app-errors.js";
import {
  type Failure,
  type Invalid,
  invalidInput,
  type Plan,
  type PlanContext,
  type PlanSummary,
  type QueryFailure,
  type ReadContext,
} from "./plan.js";
import type { CodeVerdict } from "./types.js";

declare const CHECKED: unique symbol;

/**
 * An input a definition's `check` has checked (#1990), held apart from what it gives so a checked
 * input is never read as a failure. Only a `check` makes one, so a `plan`, `summarize` or `read`
 * never sees input that wasn't checked, and a plan's step is checked once, its defaults filled in
 * once, for both. The brand says it was checked, not by whose schema: each caller passes a
 * definition's own `check` to its own `plan`, `summarize` or `read`.
 */
type Checked = { readonly input: unknown; readonly [CHECKED]: true };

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
  /** Whether main saves a version before it runs (S20). */
  readonly savesVersionFirst: boolean;
  /** `raw` checked against the command's schema, its defaults filled in, or why it's invalid. */
  readonly check: (raw: unknown) => Checked | Invalid;
  readonly summarize: (summary: PlanSummary, site: SiteDoc, input: Checked) => void;
  /**
   * Planned with what the window knows of the site, always given: a published site's page
   * keeps its old address when it's renamed (#862).
   */
  readonly plan: (site: SiteDoc, input: Checked, context: PlanContext) => Plan | Failure;
};

/** What a check that passed gave of a command's code (#2169): what's planned is exactly its draft. */
export type CheckedCode = Pick<Extract<CodeVerdict, { status: "passed" }>, "draft" | "warnings">;

/**
 * A command that writes code, as it's written: `codeOf` it is checked, sealed off, before `plan`,
 * which takes what the check gave. It's in no plan of several commands, which can't wait for a
 * check, so it has nothing to `summarize`.
 */
type CodeCommandSpec<I extends z.ZodType> = Described<I> & {
  /** The code to check, or why none is: whatever can be refused before any runs. */
  readonly codeOf: (
    site: SiteDoc,
    input: z.output<I>,
    catalogue: PlanContext["catalogue"],
  ) => { readonly source: string } | Failure;
  readonly plan: (
    site: SiteDoc,
    input: z.output<I>,
    context: PlanContext,
    code: CheckedCode,
  ) => Plan | Failure;
};

/** A command that writes code, as the command layer runs it (#2169). */
export type CodeCommandDef = Pick<CommandDef, "description" | "input" | "check"> & {
  readonly savesVersionFirst: true;
  readonly codeOf: (
    site: SiteDoc,
    input: Checked,
    catalogue: PlanContext["catalogue"],
  ) => { readonly source: string } | Failure;
  readonly planChecked: (
    site: SiteDoc,
    input: Checked,
    context: PlanContext,
    code: CheckedCode,
  ) => Plan | Failure;
};

/** A query as it's written: its `read` takes what its own schema gives. */
type QuerySpec<I extends z.ZodType> = Described<I> & {
  /** What it reads of `site`, or why there's nothing to give. */
  readonly read: (
    site: SiteDoc,
    input: z.output<I>,
    context: ReadContext,
  ) => { readonly data: unknown } | QueryFailure;
};

/** A query as the command layer runs it, whatever it takes (F-AI-1). */
export type QueryDef = Described<z.ZodType> & {
  readonly check: (raw: unknown) => Checked | Invalid;
  readonly read: (
    site: SiteDoc,
    input: Checked,
    context: ReadContext,
  ) => { readonly data: unknown } | QueryFailure;
};

/** `schema`'s check of an app's input: what it gives, or why it's invalid, in zod's words. */
function checkWith(schema: z.ZodType): (raw: unknown) => Checked | Invalid {
  return (raw) => {
    const parsed = schema.safeParse(raw, APP_PARSE);
    // Only `check` brands an input: the one place the brand is given.
    return parsed.success ? ({ input: parsed.data } as Checked) : invalidInput(parsed.error);
  };
}

/** What `check` gave, as `I` gives it: the one place the brand is taken off. */
const inputOf = <I extends z.ZodType>(checked: Checked) => checked.input as z.output<I>;

/**
 * A command AI apps can run (F-AI-1, #1990): its `plan` and `summarize` typed by its own input
 * schema's output, as `defineComponent` types a component's fields, so a field the schema lacks
 * doesn't compile. Its input is checked once, by `check`, and the rest take what that gives.
 *
 * A command that changes one page sets its plan's `target` with `targetAt` (`locations.ts`):
 * left out, the assistant's _Show_ has nothing to show, and no type says so.
 */
export function defineCommand<I extends z.ZodType>(spec: CommandSpec<I>): CommandDef {
  return {
    description: spec.description,
    input: spec.input,
    savesVersionFirst: spec.savesVersionFirst ?? true,
    check: checkWith(spec.input),
    summarize: (summary, site, checked) => spec.summarize(summary, site, inputOf<I>(checked)),
    plan: (site, checked, context) => spec.plan(site, inputOf<I>(checked), context),
  };
}

/** A command that writes code (#2169): see {@link CodeCommandSpec}. */
export function defineCodeCommand<I extends z.ZodType>(spec: CodeCommandSpec<I>): CodeCommandDef {
  return {
    description: spec.description,
    input: spec.input,
    savesVersionFirst: true,
    check: checkWith(spec.input),
    codeOf: (site, checked, catalogue) => spec.codeOf(site, inputOf<I>(checked), catalogue),
    planChecked: (site, checked, context, code) =>
      spec.plan(site, inputOf<I>(checked), context, code),
  };
}

/** A query AI apps can make (F-AI-1, #1990): its `read` typed by its own input schema's output. */
export function defineQuery<I extends z.ZodType>(spec: QuerySpec<I>): QueryDef {
  return {
    description: spec.description,
    input: spec.input,
    check: checkWith(spec.input),
    read: (site, checked, context) => spec.read(site, inputOf<I>(checked), context),
  };
}
