import { compileFunction } from "node:vm";
import {
  COMPONENT_PROBLEMS,
  COMPONENT_SOURCE_MAX,
  type ComponentProblem,
  type ComponentProblemCode,
} from "@webforge/model";
import { compileComponent } from "@webforge/pipeline/compile-component";
import { trialAnswer } from "@webforge/pipeline/testing";
import { problemWords } from "@webforge/site-components/catalogue-data";
import { describe, expect, it, vi } from "vitest";
import { page } from "../../component-view/view-page.test-helper.js";
import type { ReadAnswer } from "../../shared/component-view-protocol.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { createComponentCheck } from "./component-check.js";
import type { ReadOutcome, ViewEnd } from "./component-view.js";

// The check of a component (C8, #2166) with the real compiler and the view's real page, both in this
// process: what each mistake is told as.

type Compiled = Awaited<ReturnType<ComponentCompiler["compile"]>>;

/** Runs a component's code with its lines where a window has them. */
const asInAWindow = (code: string, address: string) =>
  compileFunction(code, ["module", "exports", "require"], { filename: address });

/** What the compiler's process answers, made here. */
function compiledHere(source: string): Compiled {
  const { status: _, ...answer } = compileComponent(source);
  return "code" in answer
    ? { type: "component-compiled", ...answer }
    : { type: "component-refused", ...answer };
}

/**
 * A check whose compiler and view are here. `compiled` and `lost` stand in for what can't be done
 * in this process: a compile that hangs, a view that's ended, by Webforge's quitting if it `quits`.
 */
function setUp({
  compiled = [],
  lost,
  quits = false,
}: {
  compiled?: Compiled[];
  lost?: ViewEnd;
  quits?: boolean;
} = {}) {
  const compile = vi.fn(async (source: string) => compiled.shift() ?? compiledHere(source));
  const views: { read: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> }[] = [];
  let mayStart = true;
  const { check, stop } = createComponentCheck({
    compiler: { compile },
    mayStart: () => mayStart,
    makeView: () => {
      const view = {
        read: vi.fn(async ({ module, code }: { module: string; code: string }) => {
          if (quits) mayStart = false;
          return lost === undefined
            ? ((await page({ [module]: code }, asInAWindow).read(module)) as ReadAnswer)
            : ({ status: "lost", end: lost } satisfies ReadOutcome);
        }),
        end: vi.fn(),
        ended: () => undefined,
      };
      views.push(view);
      return view;
    },
  });
  return {
    check,
    stop,
    compile,
    views,
    quit: () => {
      mayStart = false;
    },
  };
}

/** A component with `fields` and `defaults`, on lines of their own, after `before`. */
const define = (fields = "{}", defaults = "{}", rest = 'label: "Card", place: "section"') =>
  `import { defineCustomComponent } from "@webforge/component";
export default defineCustomComponent({
  ${rest},
  fields: ${fields},
  defaults: ${defaults},
  render: () => <p>a</p>,
});`;

const drawing = (markup: string) => define().replace("<p>a</p>", markup);

/** A list field of a `caption`, with `more` in it. */
const list = (item: string, defaults = "{}") =>
  `{ rows: { kind: "list", label: "R", itemLabel: "I", fields: { ${item} }, defaults: ${defaults} } }`;
const text = '{ kind: "text", label: "T" }';

type Case = {
  readonly source: string;
  readonly setUp?: Parameters<typeof setUp>[0];
  readonly is: Omit<ComponentProblem, "code">;
};

const failed = (reason: "timeout" | "memory", again = false): Compiled => ({
  type: "component-failed",
  reason,
  ...(again ? { again } : {}),
});

/** One broken component for each thing the check can say, which the compiler holds to be all. */
const BROKEN: Readonly<Record<ComponentProblemCode, Case>> = {
  "too-long": { source: "a".repeat(COMPONENT_SOURCE_MAX + 1), is: {} },
  syntax: { source: "\nexport default (", is: { line: 2 } },
  namespace: { source: "namespace A { export const a = 1 }\nexport default 1", is: { line: 1 } },
  "too-complex": { source: `export default ${"[".repeat(20_000)}${"]".repeat(20_000)}`, is: {} },
  "too-large": {
    source: define(),
    setUp: { compiled: [{ type: "component-refused", refusals: [{ reason: "too-large" }] }] },
    is: {},
  },
  tags: { source: drawing("<div>\n<p>a</section></div>"), is: { line: 7, name: "</section>" } },
  import: { source: `import fs from "fs";\n${define()};fs()`, is: { line: 1, name: "fs" } },
  "dynamic-import": { source: `${define()}\nimport("fs")`, is: { line: 8 } },
  require: { source: `${define()}\nrequire("fs")`, is: { line: 8 } },
  "runs-text": { source: `${define()}\neval("1")`, is: { line: 8 } },
  "no-such-name": {
    source: `import { Modal } from "@webforge/component";\n${drawing("<Modal />")}`,
    is: { line: 1, name: "Modal" },
  },
  network: { source: `${define()}\nfetch("/a")`, is: { line: 8, name: "fetch" } },
  address: {
    source: drawing('<img src="https://x.test/a.png" />'),
    is: { line: 6, name: "https://x.test/a.png" },
  },
  "address-in-text": {
    source: `${define()}\nexport const a = "https://x.test";`,
    is: { line: 8, name: "https://x.test" },
  },
  script: { source: drawing("<script>{'a()'}</script>"), is: { line: 6 } },
  handler: { source: drawing("<b onClick={() => 1}>a</b>"), is: { line: 6, name: "onClick" } },
  timeout: { source: `while (true);\n${define()}`, setUp: { lost: "timeout" }, is: {} },
  memory: { source: define(), setUp: { lost: "memory" }, is: {} },
  crash: { source: `window.close();\n${define()}`, setUp: { lost: "broken" }, is: {} },
  threw: {
    source: `${define()}\nthrow new Error("No\\nrows");`,
    is: { line: 8, details: "No rows" },
  },
  "not-a-component": { source: "export default () => <p>a</p>;", is: {} },
  definition: {
    source: define("{}", "{}", 'label: "Card", place: "section",\n  colour: "red"'),
    is: { line: 4, name: "colour" },
  },
  "part-missing": { source: define().replace("  defaults: {},\n", ""), is: { name: "defaults" } },
  "part-wrong": { source: define("[]"), is: { line: 4, name: "fields" } },
  label: { source: define("{}", "{}", 'label: "", place: "section"'), is: { line: 3 } },
  place: { source: define("{}", "{}", 'label: "Card",\n  place: "page"'), is: { line: 4 } },
  category: {
    source: define("{}", "{}", 'label: "Card", place: "section", category: ""'),
    is: { line: 3 },
  },
  "own-name": { source: define(`{\n note: ${text} }`), is: { line: 5, name: "note" } },
  "field-name": {
    source: define(`{\n "Bad name": ${text} }`),
    is: { line: 5, name: "Bad name" },
  },
  "field-kind": {
    source: define('{ at: {\n kind: "date", label: "A" } }'),
    is: { line: 5, field: "at" },
  },
  "field-option": {
    source: define('{ at: { kind: "text", label: "A",\n responsive: true } }', '{ at: "" }'),
    is: { line: 5, field: "at", name: "responsive" },
  },
  choices: {
    source: define(
      '{ at: { kind: "select", label: "A", options: [{ value: "a", label: "A" }, { value: "a", label: "B" }] } }',
      '{ at: "a" }',
    ),
    is: { line: 4, field: "at" },
  },
  "no-default": { source: define(`{ at: ${text} }`), is: { line: 5, field: "at" } },
  "default-value": {
    source: define(`{ at: ${text} }`, "{\n at: 1 }"),
    is: { line: 6, field: "at" },
  },
  "placed-default": {
    source: define('{ at: { kind: "media", label: "A" } }', '{\n at: "a" }'),
    is: { line: 6, field: "at" },
  },
  "stray-default": { source: define("{}", '{\n at: "a" }'), is: { line: 6, field: "at" } },
  "item-id": {
    source: define(
      list(`a: ${text}`, '{ a: "" }'),
      '{ rows: [{ id: "1", a: "" },\n { id: "1", a: "" }] }',
    ),
    is: { line: 6, field: "rows" },
  },
  "too-many-fields": {
    source: `const fields: any = {}, defaults: any = {};
for (let n = 0; n < 101; n++) { fields["a" + n] = ${text}; defaults["a" + n] = ""; }
${define("fields", "defaults")}`,
    is: { line: 6 },
  },
  "fields-too-long": {
    source: `const long = "x".repeat(1_100_000);\n${define(`{ at: ${text} }`, "{ at: long }")}`,
    is: {},
  },
};

const codes = Object.keys(COMPONENT_PROBLEMS) as ComponentProblemCode[];

describe("what the check says of a broken component (C8, #2166)", () => {
  it.each(codes)("%s, with where it is and words", async (code) => {
    const { source, is, setUp: how } = BROKEN[code];
    const { check } = setUp(how);

    const answer = await check(source);

    const problem = { code, ...is };
    if (COMPONENT_PROBLEMS[code] === "error") {
      expect(answer).toEqual({ status: "refused", problems: [problem] });
    } else {
      expect(answer).toMatchObject({ status: "passed", warnings: [problem] });
    }
    // Every name is in the words, whole, and nothing is left to fill in.
    const words = problemWords(problem);
    for (const each of [is.name, is.field]) if (each) expect(words).toContain(`“${each}”`);
    expect(words).not.toMatch(/\{(?!appName)/);
  });

  it("names a list's item's field with its list's", async () => {
    const { check } = setUp();
    const cases = [
      [list("a: { kind: 'icon', label: 'A' }"), "{ rows: [] }", "field-kind", "rows.a"],
      [list("a: { kind: 'text' }", '{ a: "" }'), "{ rows: [] }", "part-missing", "rows.a"],
      [list(`a: ${text}`), "{ rows: [] }", "no-default", "rows.a"],
      [list(`a: ${text}`, '{ a: "", b: "" }'), "{ rows: [] }", "stray-default", "rows.b"],
      [list(`a: ${text}`, '{ a: "" }'), '{ rows: [{ id: "1" }] }', "no-default", "rows.a"],
    ] as const;
    for (const [fields, defaults, code, field] of cases) {
      expect(await check(define(fields, defaults))).toMatchObject({
        status: "refused",
        problems: [{ code, field }],
      });
    }
    expect(await check(define(list(`id: ${text}`), "{ rows: [] }"))).toMatchObject({
      problems: [{ code: "own-name", name: "id" }],
    });
    // Not "a value of its kind": what's missing is said, on the item's line.
    const noId = define(
      list(`a: ${text}`, '{ a: "" }'),
      '{ rows: [{ id: "1", a: "" },\n { a: "" }] }',
    );
    expect(await check(noId)).toEqual({
      status: "refused",
      problems: [{ code: "item-id", field: "rows", line: 6 }],
    });
  });
});

describe("the check of a component (C8, #2166)", () => {
  it("passes a good one, with all of it a site keeps, from a view of its own it ends", async () => {
    const { check, views } = setUp();
    const source = define(`{ title: ${text} }`, '{ title: "Hi" }');

    expect(await check(source)).toEqual({
      status: "passed",
      draft: {
        source,
        contract: 1,
        descriptor: {
          label: "Card",
          place: "section",
          fields: { title: { kind: "text", label: "T" } },
          defaults: { title: "Hi" },
        },
      },
      warnings: [],
    });
    expect(await check(source)).toMatchObject({ status: "passed" });
    // Another each time, and each ended.
    expect(views).toHaveLength(2);
    for (const view of views) expect(view.end).toHaveBeenCalledOnce();
  });

  it.each([
    "weddings",
    "carousel",
    "tabs",
    "larger-pictures",
    "table",
    "progress",
    "progress-put-right",
    "tabindex",
    "tabindex-put-right",
  ])("passes one an AI wrote with nothing named: %s", async (name) => {
    expect(await setUp().check(trialAnswer(name))).toMatchObject({
      status: "passed",
      warnings: [],
    });
  });

  it("refuses the one an AI gave a field of Webforge's own name, saying which", async () => {
    const answer = await setUp().check(trialAnswer("note"));
    expect(answer).toEqual({
      status: "refused",
      problems: [{ code: "own-name", name: "note", line: 29 }],
    });
  });

  it("says why it refuses one whose own toJSON gives something else", async () => {
    const source = define("{}", "{}", 'label: "Card", place: "section", toJSON: () => null');
    expect(await setUp().check(source)).toEqual({
      status: "refused",
      problems: [{ code: "definition" }],
    });
  });

  it("never runs code that its read refuses, and gives all it found there", async () => {
    const { check, views } = setUp();
    const source = `import "fs";\n${drawing("<b onClick={() => 1}>a</p>")}\nfetch("/a")`;

    expect(await check(source)).toMatchObject({
      status: "refused",
      problems: [
        { code: "import", line: 1 },
        { code: "tags", line: 7 },
        { code: "network", line: 9 },
        { code: "handler", line: 7 },
      ],
    });
    expect(views).toHaveLength(0);
  });

  it("asks a compile that ran out of time once more, then says it's the code", async () => {
    const slow = setUp({ compiled: [failed("timeout", true)] });
    expect(await slow.check(define())).toMatchObject({ status: "passed" });
    expect(slow.compile).toHaveBeenCalledTimes(2);

    const hung = setUp({ compiled: [failed("memory", true), failed("memory")] });
    expect(await hung.check(define())).toEqual({
      status: "refused",
      problems: [{ code: "memory" }],
    });
    expect(hung.views).toHaveLength(0);
  });

  it.each([
    ["start", { compiled: [{ type: "component-failed", reason: "start" }] }],
    ["unknown", { compiled: [{ type: "component-failed", reason: "worker" }] }],
    ["start", { lost: "start" }],
    ["unknown", { lost: "main-memory" }],
    ["closed", { lost: "ended" }],
  ] as const)("gives no verdict, %s, for what isn't the code's doing", async (reason, how) => {
    const { check } = setUp(how as Parameters<typeof setUp>[0]);
    expect(await check(define())).toEqual({ status: "failed", reason });
  });

  it("takes turns, and is closed by a stop, while the next one asked for runs", async () => {
    const { check, stop, views, compile } = setUp();
    const asked = [check(define()), check(define())];
    await expect.poll(() => views.length).toBe(1);
    stop();
    expect(views[0]?.end).toHaveBeenCalled();
    const next = check(define());

    expect(await Promise.all(asked)).toEqual([
      { status: "failed", reason: "closed" },
      { status: "failed", reason: "closed" },
    ]);
    expect(await next).toMatchObject({ status: "passed" });
    // The second never started.
    expect(compile).toHaveBeenCalledTimes(2);
    expect(views).toHaveLength(2);
  });

  it("blames no code for a view that Webforge's quitting closed", async () => {
    const { check } = setUp({ lost: "broken", quits: true });
    expect(await check(define())).toEqual({ status: "failed", reason: "closed" });
  });

  it("starts nothing once Webforge is closing", async () => {
    const { check, quit, compile } = setUp();
    quit();
    expect(await check(define())).toEqual({ status: "failed", reason: "closed" });
    expect(compile).not.toHaveBeenCalled();
  });
});
