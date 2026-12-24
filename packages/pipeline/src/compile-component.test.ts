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

  it("keeps today's JavaScript as it's written", () => {
    expect(codeOf("export default (a: any) => a?.b ?? 1")).toContain("(a) => a?.b ?? 1");
  });

  it("runs its imports first, wherever they are, with the lines it had", () => {
    const source = `const a = b;
import {
  b, // One of two
  c as d,
} from "react";
import e, * as all from "react";
export default [a, d, e, all.c, new Error().stack];`;
    const react = { __esModule: true, default: 3, b: 1, c: 2 };
    const values = run(source, { react }).exports.default as unknown[];
    expect(values.slice(0, 4)).toEqual([1, 2, 3, 2]);
    // The function's two lines come first.
    expect(values[4]).toMatch(/<anonymous>:9:/);
  });

  // sucrase takes each of these out with its own `;`, so `value` would be called with what's below.
  it.each([
    "type X = 1;",
    "type X<T> = 1;",
    "export type X = 1;",
    "interface X {}",
    "interface X<T> {}",
    "interface X extends Y {}",
    "export interface X {}",
    "declare const x: 1;",
    "declare type X = 1;",
    "declare namespace N { const x: 1 }",
    'import type X from "y";',
    'import { X } from "y";',
    "export { value };",
    "type X = 1; type Y = 2;",
  ])("keeps the lines around %j apart", (between) => {
    const source = `let ran = 0;
const value = (() => 1) as () => number
${between}
(() => { ran = 1 })()
export default [value, ran];`;
    const [value, ran] = run(source, {}).exports.default as [() => number, number];
    expect([value(), ran]).toEqual([1, 1]);
  });

  it("may have a pasted icon's attributes, by the names React has for them", () => {
    const jsx = (_: unknown, props: unknown) => props;
    const source = `export default () => <use xlink:href="#a" xml:space={"b"} data-c="1" />`;
    const draw = run(source, { "react/jsx-runtime": { jsx } }).exports.default as () => unknown;
    expect(draw()).toEqual({ xlinkHref: "#a", xmlSpace: "b", "data-c": "1" });
  });

  it.each([
    ["a type from any module", 'import type { X } from "fs"; let a: X; export default a'],
    ["a type an import doesn't say is one", 'import { X } from "./types"; let a: X; export {}'],
    ["an import of nothing but types", 'import { type X } from "./types"; let a: X; export {}'],
    ["a type in a list of exports", "const Card = 1; type Props = {}; export { Card, Props }"],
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
    [
      "a module's types",
      'declare module "x" { namespace A { const a: 1 } }\ndeclare module "y";\nexport default 1',
    ],
    ["the word namespace", "// namespace A {}\nexport default <p>\nmodule B {`\nnamespace C`}</p>"],
    [
      "a type's namespace",
      "type A = {\n  namespace: string\n  module: B\n  type\n  b: 1\n}\nexport default 1",
    ],
    ["a variable called type", "export default (type: any): type is string => type === 1"],
    ["an argument called module", "export default (module: any): module is string => !!module"],
    ["an argument called declare", "export default (declare: any): declare is string => !!declare"],
    ["a check of an argument called type", "function f(type: any): asserts type is 1 {}"],
    ["a type over names called type", 'type A = { [type in "a"]: string }; export default 1'],
    ["a type over names called declare", 'type A = { [declare in "a"]: 1 }; export default 1'],
    ["a type that asks about declare", "type A<declare> = declare extends 1 ? 1 : 2; export {}"],
    ["an element's attributes named so", "export default <a type b='1' declare c='2' />"],
    [
      "a dotted one in it",
      "declare namespace A.B { namespace C { const x: 1 } }\nexport default 1",
    ],
    ["a type of what's called type", "const type = 1;\nexport const a = (b: typeof type) => b"],
    [
      "a type of what's called module",
      "export const a = (module: 1) => {\n  return function b(c: typeof module) { return c };\n}",
    ],
    [
      "a type of what's called namespace",
      "const namespace = 1;\nexport function a(b: typeof namespace) { return b }",
    ],
    ["a default interface", "export default interface A {}"],
    ["a type that asks about one", "type A<type> = type extends string ? 1 : 2; export default 1"],
    ["a function called module", "export default function module() {}"],
    ["an HTML comment in a text", 'export default "<!-- a -->"; // <!-- b -->'],
    ["the type Function", "let f: Function; export default 1"],
    ["a constructor only read", "export default (a: object) => a.constructor === Object"],
    ["a name worked out as it runs", "export default (a: any, b: string) => a[b]"],
  ])("may have %s", (_, source) => {
    expect(refusals(source)).toEqual([]);
  });

  // sucrase's own fault, unlike TypeScript: with the type gone, the next line's `(` calls `f`.
  it.each(["f as any", "f satisfies any"])("runs %s on into a line that starts with (", (typed) => {
    const source = `const f = (a?: number) => a;\nconst b = ${typed}\n(1)\nexport default b;`;
    expect(run(source, {}).exports.default).toBe(1);
  });

  // The check is no boundary (ADR 0028 point 1): the hidden view's policy, with no `unsafe-eval`,
  // stops these. Here so that nobody takes the check for one.
  it.each([
    'globalThis["ev" + "al"]("1")',
    'const C = (() => {}).constructor; C("1")()',
    '(() => {}).constructor.call(null, "1")()',
    'setTimeout("1")',
    'arguments[2]("fs")',
    "const { exports: e } = module",
    'Reflect.get(globalThis, "eval")("1")',
  ])("gets past the check when it hides what it does: %s", (source) => {
    expect(refusals(source)).toEqual([]);
  });
});

describe("a component that's refused", () => {
  it.each([
    ['import "fs"', "import@1"],
    ['import fs from "fs"; fs()', "import@1"],
    ['import { a } from "./a.js"; a()', "import@1"],
    ['import a from "react/../fs"; a()', "import@1"],
    ['import * as exports from "react"; export { exports }', "require@1"],
    ['\nimport { a as require } from "react"; export { require }', "require@2"],
    ['const a = import("react")', "dynamic-import@1"],
    [`namespace A { let x = \`\${1}\`;\nnamespace B { let y = 1 } }`, "namespace@1"],
    ['import exports from "react"; export { exports }', "require@1"],
    ["\nconst module = 1", "syntax@2"],
    ["let { module } = window", "syntax@1"],
    ["\n\nexport class module {}", "syntax@3"],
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
    ["namespace A.B { let x = 1 }", "namespace@1"],
    ["module A { let x = 1 }", "namespace@1"],
    ['module "a b" { let x = 1 }', "namespace@1"],
    ["module 'a' { let x = 1 }", "namespace@1"],
    ["namespace \\u0041 { export const x = 1 }", "namespace@1"],
    ["module \\u0041 { export const x = 1 }", "namespace@1"],
    ["\nexport module A.B { export const x = 1 }", "namespace@2"],
    [`const a = \`\${1}{\`;\nnamespace A {\nnamespace B { let x = \`\${1}{\` } }`, "namespace@2"],
    ["namespace /* } */ A { let x = 1 }", "namespace@1"],
    ["namespace \u00c9t\u00e9 { let x = 1 }", "namespace@1"],
    ["function f() {\n  namespace A { let x = 1 }\n}", "namespace@2"],
    ["declare namespace B { let y: 1 }\nnamespace A { let x = 1 }", "namespace@2"],
    ["\n<xlink:use />", "syntax@2"],
    ['<use\n  sodipodi:type="arc" />', "syntax@2"],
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
    const source = 'eval("1");\nimport "fs";\nrequire("a");\nnamespace A { let a }\neval("1");';
    const result = compileComponent(source);
    expect(result).toEqual({
      status: "refused",
      refusals: [
        { reason: "runs-text", line: 1 },
        { reason: "import", name: "fs", line: 2 },
        { reason: "require", line: 3 },
        { reason: "namespace", line: 4 },
        { reason: "runs-text", line: 5 },
      ],
    });
  });

  // sucrase says where the arrow is, and not what's wrong inside it.
  it.each([
    [
      "a block",
      "\nconst C = ({ a }: P) => {\n  const x = 1;\n  const y = x +;\n}; const z = 1;",
      4,
    ],
    ["brackets", "const C = ({ a }: P) => (\n  <div>\n    {a +}\n  </div>\n);", 3],
    ["an expression", "const C = (a: P) =>\n  a +\n  ;", 3],
    ["a type before it", "const C = (a: P): Q<R> => {\n  return a +;\n};", 2],
    ["a type of its own", "const C = <T,>(a: T) => {\n  return a +;\n};", 2],
    ["an async one", "const C = async (a: T) => {\n  await a +;\n};", 2],
    ["one in a call", "f((a: T) => {\n  return a +;\n}, [a]);", 2],
    [
      "one in another",
      "const C = ({ all }: P) => {\n  return (\n    <ul>\n      {all.map((a) => {\n        return <li>{a +}</li>;\n      })}\n    </ul>\n  );\n};",
      5,
    ],
    ["its parameters", "const a = 1;\nconst C = (a.b) => {\n  return 1;\n};\nconst c = 1;", 2],
    ["a second arrow", "const C = (a) => (b)\n  => c;\nconst d = 1;", 2],
    ["a colon", "const a = { b: : c\n  d };", 1],
    ["an element", "const a = (\n  <ul>\n\n    <li>{a +}</li>\n  </ul>\n);", 4],
    ["an element with attributes", 'const a = <a\n  b="1"\n  c={d +}\n/>;', 3],
    [
      "an element's handler",
      "const a = (\n  <a\n    onClick={(event) => {\n      f(event);\n      g(a +);\n    }}\n  />\n);",
      5,
    ],
    [
      "a handler with a type",
      "const a = <a onClick={(e): void => {\n  f(e);\n  g(e +);\n}} />;",
      3,
    ],
    [
      "an element after its handler",
      "const a = (\n  <button onClick={() => close()}>\n    Close\n    {a +}\n  </button>\n);",
      4,
    ],
    // Its line is right at once: reading it again finds the same place, and must stop there.
    ["an empty choice", "const a = (\n  <p>\n    <b>{c ? }</b>\n  </p>\n);", 3],
    [
      "a call given a type",
      'const a = useState<string>("a";\nconst b = <p>{a}</p>;\nconst c = { d: 1 };',
      1,
    ],
    [
      "an element after three others",
      "const a = (\n<p b={c}>\n<i b={c} />\n<i b={c} />\n<i b={c} />\n<i d={e +} />\n</p>\n);",
      6,
    ],
    ["a line below a comment", "// The title (<h1>)\nconst a = 1 +;\nconst b = { c: 1 };", 2],
    ["a comparison", "const a = b <\n  c d;\nconst e = <a />;", 2],
  ])("gives the line of a syntax error in %s", (_, source, line) => {
    expect(refusals(source)).toEqual([`syntax@${line}`]);
  });

  it("gives the line at the end of a long source with many elements", () => {
    // Each element read again takes its share of this: all of them would take a minute.
    const elements = "const a = <a />;\n".repeat(5_500);
    expect(refusals(`${elements}const b = 1 +;`)).toEqual(["syntax@5501"]);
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

  it("is refused for its size when that's more than any text can have", () => {
    const names = `import { ${"x".repeat(30_000)} as a } from "react"`;
    expect(refusals(`${names};\n${"a;".repeat(34_000)}`)).toEqual(["too-large@undefined"]);
  });

  it("isn't refused for its size when it's all elements, the most that ordinary code grows", () => {
    const elements = "<a/>".repeat((COMPONENT_SOURCE_MAX - 100) / 4);
    const code = codeOf(`export default () => <>${elements}</>`);
    expect(code.length).toBeGreaterThan(9 * COMPONENT_SOURCE_MAX);
  });
});
