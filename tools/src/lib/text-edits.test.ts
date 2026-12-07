import {
  addEntry,
  addImport,
  addImportLine,
  insertAfter,
  insertBefore,
} from "@webforge/tools/lib/text-edits";
import { describe, expect, it } from "vitest";

// The text edits `pnpm scaffold` and `pnpm new-component` register what they write with (#1985).
// Their tests run them on the repository's files; these check each edit on its own.

describe("text edits", () => {
  it("inserts before or after what it finds, and says what it can't find", () => {
    expect(insertBefore("a c", "c", "b ")).toBe("a b c");
    expect(insertAfter("a c", "a", " b")).toBe("a b c");
    expect(() => insertBefore("a", "z", "b")).toThrow('can\'t find "z"');
    expect(() => insertAfter("a", "z", "b")).toThrow('can\'t find "z"');
  });

  it("adds an import to one of the same module, or on a line of its own", () => {
    const text = 'import { a } from "./a.js";\nimport type { T } from "./t.js";\n\nconst x = 1;\n';

    expect(addImport(text, "./a.js", "b")).toContain('import { a, b } from "./a.js";');
    expect(addImport(text, "./t.js", "U", true)).toContain('import type { T, U } from "./t.js";');
    expect(addImport(text, "./a.js", "a")).toBe(text);
    expect(addImport(text, "./c.js", "c")).toBe(
      'import { a } from "./a.js";\nimport type { T } from "./t.js";\nimport { c } from "./c.js";\n\nconst x = 1;\n',
    );
    expect(addImportLine("const x = 1;\n", 'import { c } from "./c.js";')).toBe(
      'import { c } from "./c.js";\nconst x = 1;\n',
    );
  });

  it("adds an entry last to a list, an object or an interface", () => {
    expect(addEntry("const L = [\n  a,\n];\n", "const L", "];", "b,")).toBe(
      "const L = [\n  a,\n  b,\n];\n",
    );
    expect(addEntry("interface I {\n  a: A;\n}\n", "interface I {", "\n}", "b: B;")).toBe(
      "interface I {\n  a: A;\n  b: B;\n}\n",
    );
    expect(() => addEntry("const L = [];", "const M", "];", "b,")).toThrow('can\'t find "const M"');
    expect(() => addEntry("const L = [", "const L", "];", "b,")).toThrow("can't find the end");
  });
});
