import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { compileComponent } from "./compile-component.js";

/** Why `source` is refused, each as `reason@line`, or nothing when it compiles. */
function refusals(source: string): string[] {
  const result = compileComponent(source);
  if (result.status === "compiled") return [];
  return result.refusals.map(({ reason, line }) => `${reason}@${line}`);
}

const PRICE_CARD = `import { useId } from "react";
import type { ReactNode } from "react";
import { defineCustomComponent } from "@webforge/component";

type Props = { title: string; children?: ReactNode };

export default function PriceCard({ title }: Props) {
  const id = useId();
  return <h2 id={id}>{title}</h2>;
}
export const card = defineCustomComponent({ render: PriceCard });
`;

/** What `source` compiles to; throws, saying why, when it's refused. */
function codeOf(source: string): string {
  const result = compileComponent(source);
  if (result.status !== "compiled") throw new Error(JSON.stringify(result.refusals));
  return result.code;
}

/** Runs a compiled module with the modules it asks for, as the hidden view will (C3). */
function run(source: string, modules: Record<string, unknown>) {
  const asked: string[] = [];
  const module = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", "require", codeOf(source))(
    module,
    module.exports,
    (name: string) => {
      asked.push(name);
      return modules[name];
    },
  );
  return { exports: module.exports, asked };
}

describe("a component that compiles", () => {
  it("is a CommonJS module that asks for React, its JSX runtime and Webforge's helpers", () => {
    const jsx = (type: unknown, props: unknown) => ({ type, props });
    const { exports, asked } = run(PRICE_CARD, {
      react: { useId: () => "a1" },
      "react/jsx-runtime": { jsx },
      "@webforge/component": { defineCustomComponent: (each: unknown) => each },
    });
    expect(asked.toSorted()).toEqual(["@webforge/component", "react", "react/jsx-runtime"]);
    const draw = exports.default as (props: { title: string }) => unknown;
    expect(draw({ title: "Trim" })).toEqual({ type: "h2", props: { id: "a1", children: "Trim" } });
    expect(exports.card).toEqual({ render: draw });
  });

  it.each([
    ["a type from any module", 'import type { X } from "fs"; let a: X; export default a'],
    ["the words in a comment", '// eval("1") require("fs") import("x")\nexport default 1'],
    ["the words in a text", 'export default "eval(require), new Function()"'],
    ["the words on the page", 'export default () => <p>eval() and require("fs")</p>'],
    [
      "properties named so",
      "const a = { require: 1, eval: 2, constructor: 3 }; export default a.require",
    ],
    ["a class's constructor", "class A { constructor() {} } export default A"],
    ["a variable called module", "export default (all: any[]) => all.map((module) => module.name)"],
    ["a global declaration", "declare global { namespace JSX { type A = 1 } }\nexport default 1"],
    ["a namespace with nothing to run", "declare namespace A { const x: 1 }\nexport default 1"],
    ["the word namespace", "// namespace A {}\nexport default <p>\nmodule B {`\nnamespace C`}</p>"],
    ["a type's namespace", "type A = { namespace: string; module: B };\nexport default 1"],
    ["an HTML comment in a text", 'export default "<!-- a -->"; // <!-- b -->'],
    ["the type Function", "let f: Function; export default 1"],
    ["a constructor only read", "export default (a: object) => a.constructor === Object"],
    ["a name worked out as it runs", "export default (a: any, b: string) => a[b]"],
  ])("may have %s", (_, source) => {
    expect(refusals(source)).toEqual([]);
  });

  // The check is no boundary (ADR 0028 point 1): the hidden view's policy, with no `unsafe-eval`,
  // stops these. Here so that nobody takes the check for one.
  it.each([
    'globalThis["ev" + "al"]("1")',
    'const C = (() => {}).constructor; C("1")()',
    '(() => {}).constructor.call(null, "1")()',
    'setTimeout("1")',
    'Reflect.get(globalThis, "eval")("1")',
  ])("gets past the check when it hides what it does: %s", (source) => {
    expect(refusals(source)).toEqual([]);
  });
});

describe("a component that's refused", () => {
  it.each([
    ['import "fs"', "import@1"],
    ['import fs from "fs"', "import@1"],
    ['import { a } from "./a.js"', "import@1"],
    ['import a from "react/../fs"', "import@1"],
    ['export * from "fs"', "import@1"],
    ['export { a } from "fs"', "import@1"],
    ['\n\nimport("react")', "dynamic-import@3"],
    ["import/**/(`fs`)", "dynamic-import@1"],
    ['require("react")', "require@1"],
    ['const r = require;\nr("react")', "require@1"],
    ['import fs = require("fs"); fs.x()', "require@1"],
    ["export = 1", "require@1"],
    ["\nmodule.exports = 1", "require@2"],
    ["exports.a = 1", "require@1"],
    ["function require() {}", "require@1"],
    ['eval("1")', "runs-text@1"],
    ['(0, eval)("1")', "runs-text@1"],
    ['\\u0065val("1")', "runs-text@1"],
    ['globalThis.eval("1")', "runs-text@1"],
    ['globalThis["eval"]("1")', "runs-text@1"],
    ['self[`eval`]("1")', "runs-text@1"],
    ["const { eval: e } = globalThis", "runs-text@1"],
    ["const { Function } = globalThis", "runs-text@1"],
    ['const { "eval": e } = globalThis', "runs-text@1"],
    ['let e; ({ ["eval"]: e } = globalThis)', "runs-text@1"],
    ["export default ({ Function: F }: any) => F", "runs-text@1"],
    ["const e = { eval }", "runs-text@1"],
    ['new Function("1")', "runs-text@1"],
    ['Function("1")', "runs-text@1"],
    ["const F = Function", "runs-text@1"],
    ['window.Function("1")', "runs-text@1"],
    ['(() => {}).constructor("1")()', "runs-text@1"],
    ['(() => {})?.["constructor"]("1")()', "runs-text@1"],
    ["(() => {}).constructor`1`()", "runs-text@1"],
    ['new ((async () => {}).constructor)("1")', "runs-text@1"],
    ["class A { copy() { return new this.constructor(); } }", "runs-text@1"],
    ['export default () => (\n  <p onClick={() => eval("1")} />\n)', "runs-text@2"],
    ['enum A {\n  b = eval("1"),\n}', "runs-text@2"],
    ['class A { [eval("a")] = 1 }', "runs-text@1"],
    ["namespace A { export const x = 1 }\nexport default A.x", "namespace@1"],
    ["\nexport module A.B { export const x = 1 }", "namespace@2"],
    [`const a = \`\${1}{\`;\nnamespace A { namespace B { let x = 1 } }`, "namespace@2"],
    ["namespace\u00a0Prix_1 // Its name\n{ let x = 1 }", "namespace@1"],
    ["const a = <p>{1}</p>;\nnamespace A { let x = 1 }", "namespace@2"],
    ["\nconst = 1", "syntax@2"],
    ["\n@sealed class A {}", "syntax@2"],
    ["\nimport.meta.url", "syntax@2"],
    ["\nawait 1", "syntax@2"],
    ["#!/usr/bin/env node\n1", "syntax@1"],
    ["\n}); evil(); (function () {", "syntax@2"],
    // A module reads `<!--y` as operators and the rest as a text; a script, as a comment and code.
    ['let y = 1;\n0 <!--y + `\neval("1")\n//`', "syntax@2"],
    ['let y = 1;\n/**/--> `\neval("1")\n//`', "syntax@2"],
  ])("%j is refused as %s", (source, refusal) => {
    expect(refusals(source)).toEqual([refusal]);
  });

  it("says each thing it's refused for, by line, and the module an import names", () => {
    const result = compileComponent('eval("1");\nimport fs from "fs";\nrequire("a");');
    expect(result).toEqual({
      status: "refused",
      refusals: [
        { reason: "runs-text", line: 1 },
        { reason: "import", name: "fs", line: 2 },
        { reason: "require", line: 3 },
      ],
    });
  });

  it("says 20 things at most, and 200 characters of a module's name", () => {
    expect(refusals('eval("1");\n'.repeat(30))).toHaveLength(20);
    const long = compileComponent(`import "${"x".repeat(300)}"`);
    expect(long).toMatchObject({ refusals: [{ reason: "import", name: "x".repeat(200) }] });
  });

  it("is refused before it's read when it's over the cap, whatever else is wrong with it", () => {
    const broken = "const = 1;";
    expect(refusals(broken.padEnd(COMPONENT_SOURCE_MAX))).toEqual(["syntax@1"]);
    expect(compileComponent(broken.padEnd(COMPONENT_SOURCE_MAX + 1))).toEqual({
      status: "refused",
      refusals: [{ reason: "too-long" }],
    });
  });

  it("is refused when it nests too deep to read", () => {
    const deep = `export default ${"[".repeat(40_000)}${"]".repeat(40_000)}`;
    expect(compileComponent(deep)).toEqual({
      status: "refused",
      refusals: [{ reason: "too-complex" }],
    });
  });

  it("is refused when its compiled code is over its own bound", () => {
    // Each use of an import's short name compiles to the long one it stands for.
    const uses = (count: number) =>
      compileComponent(`import { ${"x".repeat(1_000)} as a } from "react";\n${"a;".repeat(count)}`);
    expect(uses(900).status).toBe("compiled");
    expect(uses(1_100)).toEqual({ status: "refused", refusals: [{ reason: "too-large" }] });
  });

  it("is refused for its size before its compiled code is read, whatever else is wrong with it", () => {
    // 95,000 characters that compile to 420 million, and an `await` that no script can have.
    const names = `import { ${"x".repeat(10_000)} as a } from "react"`;
    expect(refusals(`${names};\n${"a;".repeat(42_000)}\nawait 1`)).toEqual(["too-large@undefined"]);
  });

  it("isn't refused for its size when it's all elements, the most that ordinary code grows", () => {
    const elements = "<a/>".repeat((COMPONENT_SOURCE_MAX - 100) / 4);
    const code = codeOf(`export default () => <>${elements}</>`);
    expect(code.length).toBeGreaterThan(9 * COMPONENT_SOURCE_MAX);
  });
});
