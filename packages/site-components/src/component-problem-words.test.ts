import { componentProblem } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { problemWords, readDefinition } from "./component-problem-words.js";

// Each problem's words with a component that has it are checked where one is run
// (`apps/desktop/src/component-view/component-check.test.ts`).

const ownName = (name: string) => problemWords(componentProblem("own-name", { name }));

describe("the words for a component's problem (#2166)", () => {
  it("offer another name for a field, unless that's refused too", () => {
    expect(ownName("note")).toContain("such as “noteText”");
    expect(ownName("lookSize")).not.toContain("such as");
    expect(ownName("__proto__")).not.toContain("such as");
  });

  it("list the kinds a field can be of there: no list in a list", () => {
    const kinds = (field: string) => problemWords(componentProblem("field-kind", { field }));
    expect(kinds("rows")).toMatch(/text, .* or list\.$/);
    expect(kinds("rows.at")).toMatch(/text, .* or link\.$/);
  });

  it("say only that a huge description is too long, not each of its faults", () => {
    const defaults = Object.fromEntries(Array.from({ length: 20_000 }, (_, at) => [`a${at}`, ""]));
    const huge = { label: "", place: "section", fields: {}, defaults };
    expect(readDefinition(huge)).toEqual({ problems: [{ code: "fields-too-long" }] });
  });

  it("say each limit as a number", () => {
    expect(problemWords({ code: "too-long" })).toContain("100,000");
    expect(problemWords({ code: "too-many-fields" })).toContain("100 at most");
  });
});
