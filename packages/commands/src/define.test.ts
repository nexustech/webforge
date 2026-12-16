import type { SiteDoc } from "@webforge/model";
import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { setup } from "./api.test-helper.js";
import { defineCommand, defineQuery } from "./define.js";
import { failed, invalid, type Plan, type PlanSummary, UNPUBLISHED } from "./plan.js";
import { planCommand } from "./plan-command.js";

/** A plan that changes nothing, for a command made only to be typed. */
const nothing: Plan = { action: "Nothing", structural: false, kind: "props", recipe: () => {} };

const site = (): SiteDoc => setup().history.document.getState();

describe("defineCommand and defineQuery: typed by their own schema (#1990)", () => {
  it("refuses a plan, summarize or read that reads a field its schema lacks", () => {
    const input = z.strictObject({ title: z.string() });
    defineCommand({
      description: "Typed.",
      input,
      summarize(_summary, _site, checked) {
        // @ts-expect-error: the schema has no `name`.
        void checked.name;
      },
      plan(_site, checked) {
        // @ts-expect-error: the schema has no `name`.
        void checked.name;
        expectTypeOf(checked).toEqualTypeOf<{ title: string }>();
        return checked.title === "" ? invalid("No title.") : nothing;
      },
    });
    defineQuery({
      description: "Typed.",
      input,
      read(_site, checked) {
        // @ts-expect-error: the schema has no `name`.
        void checked.name;
        return { data: checked.title };
      },
    });
  });

  it("refuses a command with no summary, or a plan that answers with a bare message", () => {
    const input = z.strictObject({});
    // @ts-expect-error: a command must say what it adds to a plan's summary (#981).
    defineCommand({ description: "Unsummarized.", input, plan: () => nothing });
    defineCommand({
      description: "Untyped answer.",
      input,
      summarize() {},
      // @ts-expect-error: a plan fails with a Failure, never a bare message.
      plan: () => "Not yet.",
    });
  });

  it("gives a defaulted field its default, typed as given", () => {
    const command = defineCommand({
      description: "Defaulted.",
      input: z.strictObject({ steps: z.int().min(1).default(1) }),
      summarize() {},
      plan(_site, checked) {
        expectTypeOf(checked.steps).toEqualTypeOf<number>();
        return { ...nothing, action: `Moved ${checked.steps}` };
      },
    });
    const checked = command.check({});
    if (failed(checked)) throw new Error(checked.message);
    expect(command.plan(site(), checked, UNPUBLISHED)).toMatchObject({ action: "Moved 1" });
    expect(command.check({ steps: 0 })).toMatchObject({ status: "invalid" });
  });

  it("plans an input with a status of its own, which is no failure", () => {
    const command = defineCommand({
      description: "A post's status.",
      input: z.strictObject({ status: z.enum(["draft", "published"]) }),
      summarize() {},
      plan: (_site, checked) => ({ ...nothing, action: `Set ${checked.status}` }),
    });
    const checked = command.check({ status: "published" });
    expect(failed(checked)).toBe(false);
    if (failed(checked)) return;
    expect(command.plan(site(), checked, UNPUBLISHED)).toMatchObject({ action: "Set published" });
  });
});

describe("a plan's steps, checked once each (#1990)", () => {
  it("plans and summarizes a step with what one check gave, its defaults filled in once", () => {
    let checks = 0;
    const seen: { plan?: number; summary?: number } = {};
    const step = defineCommand({
      description: "Counted.",
      input: z.strictObject({
        // Each check of the input runs this once: a plan's step is checked once in all.
        steps: z
          .int()
          .default(2)
          .transform((steps) => {
            checks += 1;
            return steps;
          }),
      }),
      summarize(summary: PlanSummary, _site, checked) {
        seen.summary = checked.steps;
        summary.elements.changed += 1;
      },
      plan(_site, checked) {
        seen.plan = checked.steps;
        return nothing;
      },
    });
    const plan = planCommand({ step });
    const checked = plan.check({ title: "Count", commands: [{ name: "step", input: {} }] });
    if (failed(checked)) throw new Error(checked.message);
    checks = 0;

    expect(failed(plan.plan(site(), checked, UNPUBLISHED))).toBe(false);
    expect(seen).toEqual({ plan: 2, summary: 2 });
    expect(checks).toBe(1);
  });
});
