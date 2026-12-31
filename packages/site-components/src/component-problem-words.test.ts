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

  it("give the other lines, four at most and how many more, as sure as they are (#3140)", () => {
    const on = (code: "handler" | "taken-out" | "clock", ...lines: number[]) =>
      problemWords(componentProblem(code, { name: "a", lines }));
    const guessed = (...lines: number[]) =>
      problemWords(componentProblem("taken-out", { name: "a", lines, guessed: true }));
    expect(guessed(49, 57)).toMatch(/or remove it\. It may also be on line 57\.$/);
    expect(guessed(1, 2, 3)).toMatch(/ It may also be on lines 2 and 3\.$/);
    expect(on("handler", 1, 2)).toMatch(/ It's also on line 2\.$/);
    expect(on("clock", 1, 2, 3, 4, 1_205)).toMatch(/ It's also on lines 2, 3, 4 and 1205\.$/);
    expect(on("clock", 1, 2, 3, 4, 5, 6)).toMatch(/ lines 2, 3, 4, 5 and 1 more\.$/);
    expect(on("clock", 1)).toMatch(/ a countdown\.$/);
    const later = componentProblem("clock", { lines: [1, 2], when: "emptied" });
    expect(problemWords(later)).toMatch(/ on line 2\. This happens once its lists/);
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

  it("refuse a name with nothing in it that can be seen, on its line", () => {
    const named = (label: string) =>
      readDefinition({ label, place: "section", fields: {}, defaults: {} }, [
        { path: "label", line: 4 },
      ]);
    for (const label of ["\u200B\u2060", "\u3164", "\u2800 \uFE0F", "\u202E"]) {
      expect(named(label)).toEqual({ problems: [{ code: "label", line: 4 }] });
    }
    for (const label of ["Price card", "❤️", "価格", "."]) {
      expect(named(label)).toMatchObject({ descriptor: { label } });
    }
  });

  it("say how much HTML is too much", () => {
    const told = (code: "drawing-too-long" | "filled-too-long") => problemWords({ code });
    expect(told("drawing-too-long")).toMatch(/more than \d[\d,]+ characters of HTML/);
    expect(told("filled-too-long")).toMatch(/over \d[\d,]+ characters of HTML/);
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

  it("name the text colour that goes with a background of the theme's, and no other's", () => {
    const words = (name: string) => problemWords({ code: "background", name });
    for (const [name, other] of [
      ["bg-base-100", "text-base-content"],
      ["bg-primary", "text-primary-content"],
      ["bg-base-content", "text-base-100"],
      ["bg-primary-content", "text-primary"],
    ] as const) {
      expect(words(name)).toContain(`Add “${other}”,`);
    }
    for (const name of ["bg-black", "bg-slate-900", "bg-[#fff]"]) {
      expect(words(name)).toMatch(/Add a light text colour if it's dark, or a dark one/);
    }
  });
});
