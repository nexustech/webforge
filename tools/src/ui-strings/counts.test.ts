import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { messagesIn } from "./catalogue.js";
import { checkCatalogueCounts, failsCounts, findCounts, formatCounts } from "./counts.js";

/** The keys of `source`'s messages, read as the check reads them across the catalogue. */
const keysOf = (source: string) => new Set(messagesIn(source).map(({ key }) => key));

describe("counts in the catalogue are plurals (#1754)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../../packages/i18n/src/en");

  it("fails the counts main held before #1754, picked by hand as One and Many", () => {
    // As history.ts, shell.ts and blog.ts had them: a count with no plural, and a form whose
    // plural has no .other.
    const source = [
      "export const history = {",
      '  "history.deletedMany": "Deleted {count} elements",',
      '  "shell.undoSteps.one": "Undoes this step",',
      '  "shell.undoSteps.many": "Undoes {count} steps",',
      '  "blog.banner.one": "Editing the design of “{name}”: changes show on its 1 post",',
      '  "blog.banner.many": "Editing the design of “{name}”: changes show on all {count} posts",',
      '  "canvas.rename.many": "More than one selected: select just one element to rename it.",',
      "} as const;",
    ].join("\n");

    const found = findCounts(source, "en/history.ts", keysOf(source));
    expect(found.map(({ where, fault }) => [where, fault])).toEqual([
      ["history.deletedMany", "count"],
      ["shell.undoSteps.one", "form"],
      ["shell.undoSteps.many", "count"],
      ["blog.banner.one", "form"],
      ["blog.banner.many", "count"],
      ["canvas.rename.many", "form"],
    ]);
    expect(found.every(failsCounts)).toBe(true);
  });

  it("passes a plural with both forms, a form named for its own sake, and a total", () => {
    const source = [
      "export const shell = {",
      '  "shell.undoSteps.count.one": "Undoes this step",',
      '  "shell.undoSteps.count.other": "Undoes {count} steps",',
      // A kind of link called "other", not a plural's form.
      '  "link.held.other": "Add an address: type the web address first.",',
      '  "tour.step": "Step {step} of {total}",',
      '  "siteCheck.passed": "Passed ({number})",',
      "} as const;",
    ].join("\n");

    expect(findCounts(source, "en/shell.ts", keysOf(source))).toEqual([]);
  });

  it("finds a plural's other forms in the rest of the catalogue", () => {
    const one = 'export const a = {\n  "pages.count.one": "{count} page",\n} as const;';
    const keys = new Set(["pages.count.one", "pages.count.other"]);

    expect(findCounts(one, "en/a.ts", keys)).toEqual([]);
    expect(findCounts(one, "en/a.ts", new Set(["pages.count.one"]))).toHaveLength(1);
  });

  it("reads a count in either side of a message's ?:, and reports the message once", () => {
    const source = [
      "export const a = {",
      '  "a.b": isMac ? "{count} files on a Mac" : "{count} files",',
      "} as const;",
    ].join("\n");

    expect(findCounts(source, "en/a.ts", keysOf(source)).map(({ where }) => where)).toEqual([
      "a.b",
    ]);
  });

  it("lets a count through with its reason, and fails a reason with no count left", () => {
    const source = [
      "export const a = {",
      "  // count: a code fills it, never a person's count",
      '  "a.kept": "{count} as the code has it",',
      "  // count: no longer needed",
      '  "a.fixed": "Step {step} of {total}",',
      "} as const;",
    ].join("\n");

    const found = findCounts(source, "en/a.ts", keysOf(source));
    expect(found.map(({ where, fault, escaped }) => [where, fault, escaped])).toEqual([
      ["a.kept", "count", "a code fills it, never a person's count"],
      ["a.fixed", "none", "no longer needed"],
    ]);
    expect(found.map(failsCounts)).toEqual([false, true]);
  });

  it("says what to do with each fault", () => {
    const source = 'export const a = {\n  "a.b": "{count} pages",\n} as const;';
    const report = formatCounts(findCounts(source, "en/a.ts", keysOf(source)));

    expect(report).toContain('en/a.ts:2  a.b: "{count} pages" (a count outside a plural');
    expect(report).toContain("// count: <reason>");
  });

  it("passes the app's own catalogue, so a new count outside a plural fails", () => {
    expect(checkCatalogueCounts(CATALOGUE, CATALOGUE).filter(failsCounts)).toEqual([]);
  });
});
