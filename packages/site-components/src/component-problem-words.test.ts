import { componentProblem } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { problemWords, readDefinition } from "./component-problem-words.js";

// Each problem's words with a component that has it are checked where one is run
// (`apps/desktop/src/main/component-view/component-check.test.ts`).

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

  it.each([
    // Missing, wrongly made, and one that isn't taken: each with its own words.
    [{ a: { kind: "text" } }, "part-missing", "label", /needs “label”, and it's missing\. Add it/],
    [{ a: { kind: "select", label: "A" } }, "part-missing", "options", /needs “options”/],
    [{ a: "text" }, "part-missing", "kind", /The field “a” needs “kind”/],
    [{ a: { kind: "text", label: 1 } }, "part-wrong", "label", /“label” can't be what it's set to/],
    [
      { a: { kind: "select", label: "A", options: ["a", "b"] } },
      "part-wrong",
      "options",
      /“options” can't be what it's set to in the field “a”/,
    ],
    [
      { a: { kind: "text", label: "A", colour: "red" } },
      "field-option",
      "colour",
      /isn't something the field “a” takes\. Check its spelling, or leave it out/,
    ],
  ])("tell what a field lacks from what it doesn't take: %o", (fields, code, name, words) => {
    const read = readDefinition({ label: "A", place: "section", fields, defaults: { a: "" } });
    const [problem] = "problems" in read ? read.problems : [];
    expect(problem).toEqual({ code, name, field: "a" });
    expect(problem && problemWords(problem)).toMatch(words);
  });

  it("name each part a list lacks", () => {
    const fields = { rows: { kind: "list", label: "R" } };
    const read = readDefinition({ label: "A", place: "section", fields, defaults: { rows: [] } });
    expect(read).toEqual({
      problems: ["itemLabel", "fields", "defaults"].map((name) => ({
        code: "part-missing",
        field: "rows",
        name,
      })),
    });
  });

  it("name the part of the definition that's missing, wrongly made or not taken", () => {
    const whole = { label: "A", place: "section", fields: {}, defaults: {} };
    const { fields: _, ...noFields } = whole;
    const told = (defined: unknown) => {
      const read = readDefinition(defined);
      return "problems" in read ? read.problems.map(problemWords) : [];
    };
    expect(told(noFields)).toEqual([expect.stringMatching(/“fields” is missing from what/)]);
    expect(told({ ...whole, fields: [] })).toEqual([expect.stringMatching(/“fields” can't be/)]);
    expect(told({ ...whole, defaults: undefined })).toEqual([
      expect.stringMatching(/“defaults” is missing from what/),
    ]);
    expect(told({ ...whole, description: "x" })).toEqual([
      expect.stringMatching(/“description” isn't something defineCustomComponent takes/),
    ]);
  });

  it.each([null, "text", [], undefined])("refuse with a reason what's no object: %o", (defined) => {
    expect(readDefinition(defined)).toEqual({ problems: [{ code: "definition" }] });
  });

  it("say each limit as a number", () => {
    expect(problemWords({ code: "too-long" })).toContain("100,000");
    expect(problemWords({ code: "too-many-fields" })).toContain("100 at most");
  });
});
