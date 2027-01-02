import { join } from "node:path";
import { compileFunction } from "node:vm";
import {
  COMPONENT_PROBLEMS,
  COMPONENT_SOURCE_MAX,
  type ComponentProblem,
  type ComponentProblemCode,
} from "@webforge/model";
import { createDrawingsCheck } from "@webforge/pipeline";
import { createTypeCheck as createSourceTypeCheck } from "@webforge/pipeline/check-types";
import { compileComponent } from "@webforge/pipeline/compile-component";
import { loadNodeResources } from "@webforge/pipeline/node";
import { trialAnswer } from "@webforge/pipeline/testing";
import { problemWords } from "@webforge/site-components/catalogue-data";
import { gatherTypeFiles } from "@webforge/tools/type-files";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { page } from "../../component-view/view-page.test-helper.js";
import type { ReadAnswer, TryAnswer } from "../../shared/component-view-protocol.js";
import { checkTried } from "../../worker/check-tried.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { createTurns } from "../in-turn.js";
import { createComponentCheck } from "./component-check.js";
import type { ComponentView, ReadOutcome, TryOutcome, ViewEnd } from "./component-view.js";
import type { TypeCheck } from "./type-check.js";

// The check of a component (C8, #2166) with the real compiler and the view's real page, both in this
// process: what each mistake is told as.

type Compiled = Awaited<ReturnType<ComponentCompiler["compile"]>>;

/** Runs a component's code with its lines where a window has them. */
const asInAWindow = (code: string, address: string, names: readonly string[]) =>
  compileFunction(code, names, { filename: address });

/** What the compiler's process answers, made here. */
function compiledHere(source: string): Compiled {
  const { status: _, ...answer } = compileComponent(source);
  return "code" in answer
    ? { type: "component-compiled", ...answer }
    : { type: "component-refused", ...answer };
}

const checkDrawings = createDrawingsCheck();
let styles: Awaited<ReturnType<typeof loadNodeResources>>;
beforeAll(async () => {
  styles = await loadNodeResources();
});

/** What the type check's process answers, made here: TypeScript is loaded at the first. */
let checkTypes: ReturnType<typeof createSourceTypeCheck> | undefined;
const typesHere: TypeCheck["check"] = async (source) => {
  checkTypes ??= createSourceTypeCheck(
    gatherTypeFiles(join(import.meta.dirname, "../../../../..")).types,
  );
  return checkTypes(source);
};

/** What the canvas styles worker does with its job. */
const checkedHere = async (job: Omit<Parameters<typeof checkTried>[0], "type">) =>
  (await checkTried({ type: "check-tried", ...job }, checkDrawings, styles)).problems;

/**
 * A check whose compiler and view are here. `compiled` and `lost` stand in for what can't be done
 * in this process: a compile that hangs, a view that's ended, as it reads or at the draw `lostAt`,
 * by Webforge's quitting if it `quits`.
 */
function setUp({
  compiled = [],
  lost,
  lostAt,
  quits = false,
  checkTried: read = checkedHere,
  typesOf = typesHere,
}: {
  compiled?: Compiled[];
  lost?: ViewEnd;
  lostAt?: number;
  quits?: boolean;
  checkTried?: Parameters<typeof createComponentCheck>[0]["checkTried"];
  typesOf?: TypeCheck["check"];
} = {}) {
  const typeCheck = { check: vi.fn(typesOf) };
  const answers = [...compiled];
  const compile = vi.fn(async (source: string) => answers.shift() ?? compiledHere(source));
  const views: Record<"read" | "tryOut" | "end", ReturnType<typeof vi.fn>>[] = [];
  /** The step the next view hangs at, until it's ended, and who hears it got there. */
  let hang: { readonly step: "read" | "tryOut"; readonly reached: () => void } | undefined;
  let mayStart = true;
  const { check, stop } = createComponentCheck({
    compiler: { compile },
    inTurn: createTurns(),
    mayStart: () => mayStart,
    checkTried: read,
    typeCheck,
    makeView: () => {
      let its: ReturnType<typeof page> | undefined;
      let draws = 0;
      const gone = () => {
        if (quits) mayStart = false;
        return { status: "lost", end: lost ?? "ended" } as const;
      };
      const ended = Promise.withResolvers<void>();
      /** Whether this view hangs at `step`, as one does whose code never ends: only its end is an end. */
      const hangsAt = async (step: "read" | "tryOut") => {
        if (hang?.step !== step) return false;
        hang.reached();
        hang = undefined;
        await ended.promise;
        return true;
      };
      const view = {
        read: vi.fn(async ({ module, code }: Parameters<ComponentView["read"]>[0]) => {
          if (await hangsAt("read")) return { status: "lost", end: "ended" } as const;
          if (lost !== undefined && lostAt === undefined) return gone() satisfies ReadOutcome;
          its = page({ [module]: code }, asInAWindow);
          return (await its.read(module)) as ReadAnswer;
        }),
        tryOut: vi.fn(async ({ module, values }: Parameters<ComponentView["tryOut"]>[0]) => {
          draws += 1;
          if (await hangsAt("tryOut")) return { status: "lost", end: "ended" } as const;
          if (draws === lostAt) return gone() satisfies TryOutcome;
          return (await its?.tryOut(module, values)) as TryAnswer;
        }),
        end: vi.fn(() => ended.resolve()),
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
    typeCheck,
    /** Has the next view hang at `step`; `reached` once it does. */
    holdNext: (step: "read" | "tryOut") => {
      const { promise: reached, resolve } = Promise.withResolvers<void>();
      hang = { step, reached: resolve };
      return { reached };
    },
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
  /** Only the check of its types finds it (#2167). */
  readonly typed?: true;
  readonly setUp?: Parameters<typeof setUp>[0];
  readonly is: Omit<ComponentProblem, "code">;
};

const failed = (reason: "timeout" | "memory", again = false): Compiled => ({
  type: "component-failed",
  reason,
  ...(again ? { again } : {}),
});

/** `use`, which draws with {@link PARTS}, in a component that has a text, a picture and a link. */
const withParts = (use: string) =>
  `import { Carousel, CarouselButton, Link, Picture, RichText, Slide, Tab, Tabs } from "@webforge/component";
${define(PARTS, '{ title: "Hi" }').replace("() => <p>a</p>", `(values) => { const { title, photo, go } = values;\n return ${use}; }`)}`;
const PARTS =
  '{ title: { kind: "text", label: "T" }, photo: { kind: "media", label: "P" }, go: { kind: "link", label: "G" } }';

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
  "drawing-too-long": { source: drawing('<p>{"a".repeat(100_001)}</p>'), is: {} },
  "too-many-slides": {
    source: withParts(
      '<Carousel label="A">{Array.from({ length: 101 }, (_, n) => <Slide key={n}>a</Slide>)}</Carousel>',
    ),
    is: {},
  },
  "filled-too-long": {
    source: withParts(
      "<div>{title}{photo && Array.from({ length: 600 }, (_, n) => <Picture key={n} value={photo} />)}</div>",
    ),
    is: { when: "turned" },
  },
  "too-many-classes": {
    source: drawing(
      '<p className={Array.from({ length: 401 }, (_, n) => "a-" + n).join(" ")}>a</p>',
    ),
    is: {},
  },
  "loose-list-item": { source: drawing("<div><li>a</li></div>"), is: {} },
  "loose-table-part": { source: drawing("<div><tr><td>a</td></tr></div>"), is: {} },
  "loose-in-table": {
    source: drawing(
      "<table><tbody><main><table><tbody><tr><td>a</td></tr></tbody></table></main></tbody></table>",
    ),
    is: {},
  },
  // Nothing found yet makes a browser move a tag outside a table: the cleaning closes them all.
  moves: { source: define(), setUp: { checkTried: async () => [{ code: "moves" }] }, is: {} },
  "unknown-behaviour": {
    source: withParts('<Carousel label="A" dots={"below" as any}><Slide>a</Slide></Carousel>'),
    is: {},
  },
  "misplaced-part": {
    source: withParts('<Carousel label="A"><p>a</p></Carousel>'),
    is: {},
  },
  empty: { source: drawing("<div></div>"), is: {} },
  "taken-out": {
    source: drawing("<div>a\n<progress value={1} /></div>"),
    is: { line: 7, name: "<progress>" },
  },
  form: {
    source: drawing('<form>a\n<label>Name <input name="a" /></label><textarea /></form>'),
    is: { line: 6 },
  },
  // Put together here, so nothing that compiles this file's classes reads one.
  "class-sign": {
    source: drawing(`<p className="p-[1px${";"}]">a</p>`),
    is: { line: 6, name: `p-[1px${";"}]` },
  },
  "class-slash": {
    source: drawing(`<p className="before:content-['/${"'"}]">a</p>`),
    is: { line: 6, name: `before:content-['/${"'"}]` },
  },
  "class-function": {
    source: drawing('<p className="p-[theme(--spacing)]">a</p>'),
    is: { line: 6, name: "p-[theme(--spacing)]" },
  },
  "class-written": {
    source: drawing('<p className="[&_a:p-4">a</p>'),
    is: { line: 6, name: "[&_a:p-4" },
  },
  "class-at-rule": {
    source: drawing('<p className="[@layer_x]:p-4">a</p>'),
    is: { line: 6, name: "[@layer_x]:p-4" },
  },
  "class-loads": {
    source: drawing('<p className="bg-[url(a.png)]">a</p>'),
    is: { line: 6, name: "bg-[url(a.png)]" },
  },
  "class-page": {
    source: drawing('<p className="p-4 modal">a</p>'),
    is: { line: 6, name: "modal" },
  },
  "class-round-parts": {
    source: withParts(
      '<div className="space-y-4"><Carousel label="A"><Slide>a</Slide></Carousel></div>',
    ),
    is: { line: 8, name: "space-y-4" },
  },
  "class-arrow": {
    source: withParts(
      '<Carousel label="A" controls={<CarouselButton goes="next" className="btn active:scale-95">a</CarouselButton>}><Slide>a</Slide></Carousel>',
    ),
    is: { line: 8, name: "active:scale-95" },
  },
  "dead-button": { source: drawing("<div>a<button>b</button></div>"), is: {} },
  background: {
    source: drawing('<div className="bg-base-100"><p className="text-lg">a</p></div>'),
    is: { line: 6, name: "bg-base-100" },
  },
  "no-such-field": {
    source: withParts("<p>{title}{values.titel}</p>"),
    is: { line: 8, name: "titel" },
  },
  "no-such-option": {
    source: withParts('<div>{title}\n<Picture value={photo} {...{ alt: "a" }} /></div>'),
    is: { line: 9, name: "alt", field: "Picture" },
  },
  "option-needed": {
    source: withParts("<div>{title}{(<Link {...({} as any)}>{go && title}</Link>)}</div>"),
    is: { name: "value", field: "Link" },
  },
  clock: { source: drawing("<p>\n{new Date().getFullYear()}</p>"), is: { line: 7 } },
  effect: {
    source: `import { useEffect } from "react";\n${drawing("<p>a</p>").replace("() => <p>", '() => { useEffect(() => { document.title = "a"; }); return <p>').replace("</p>,", "</p>; },")}`,
    is: { line: 7, name: "useEffect" },
  },
  "type-choice": {
    source: define(
      '{ tone: { kind: "select", label: "T", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] } }',
      '{ tone: "a" }',
    ).replace("() => <p>a</p>", '({ tone }) => <p>{tone === "c" ? 1 : 2}</p>'),
    typed: true,
    is: { line: 6, field: "tone", name: "c" },
  },
  "type-value": {
    source: withParts("<div>{title}{false && <Picture value={title} />}</div>"),
    typed: true,
    is: { line: 8, field: "Picture", name: "value" },
  },
  "type-unknown": {
    source: drawing("<p>a{false && nope}</p>"),
    typed: true,
    is: { line: 6, name: "nope" },
  },
  "type-other": {
    source: drawing('<p>a{"a".nope}</p>'),
    typed: true,
    is: { line: 6, details: "Property 'nope' does not exist on type '\"a\"'." },
  },
};

const codes = Object.keys(COMPONENT_PROBLEMS) as ComponentProblemCode[];

describe("what the check says of a broken component (C8, #2166)", () => {
  it.each(codes)("%s, with where it is and words", async (code) => {
    const { source, is, setUp: how, typed } = BROKEN[code];
    const { check } = setUp(how);

    const answer = await check(source, undefined, typed && "with-check");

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

  /** What's found of each `code` in `source`: its first line, then the others. */
  const linesOf = async (source: string, code: ComponentProblemCode) => {
    const answer = await setUp().check(source);
    const all =
      answer.status === "refused"
        ? answer.problems
        : answer.status === "passed"
          ? answer.warnings
          : [];
    return all
      .filter((each) => each.code === code)
      .map(({ line, alsoOn = [] }) => [line, ...alsoOn]);
  };

  it.each([
    ["handler", drawing("<b onClick={() => 1}>a\n<i onClick={() => 1}>a</i></b>"), [6, 7]],
    ["network", `${define()}\nfetch("/a");\nfetch("/b");`, [8, 9]],
    ["require", `${define()}\nrequire("fs");\nrequire("os");`, [8, 9]],
    ["runs-text", `${define()}\neval("1");\neval("2");`, [8, 9]],
    ["script", drawing("<div><script>a</script>\n<script>b</script></div>"), [6, 7]],
    ["taken-out", drawing("<p tabIndex={0}>a\n<b tabIndex={1}>b</b></p>"), [6, 7]],
    ["form", drawing("<div>a<input />\n<select /></div>"), [6, 7]],
    ["class-page", drawing('<p className="modal">a\n<b className="modal">b</b></p>'), [6, 7]],
    ["no-such-field", withParts("<p>{title}{values.titel}\n{values.titel}</p>"), [8, 9]],
    [
      "clock",
      `const now = Date.now();\n${drawing("<p>{now}\n{new Date().getDay()}\n{Date.now()}</p>")}`,
      [1, 8, 9],
    ],
  ] as const)(
    "gives a repeated mistake once, with every line: %s (#3140)",
    async (code, source, lines) => {
      expect(await linesOf(source, code)).toEqual([lines]);
    },
  );

  it("tells of a tag a list draws many times once, on the one line it's on", async () => {
    const many = drawing(
      "<div>{Array.from({ length: 50 }, (_, n) => <p key={n} tabIndex={n}>a</p>)}</div>",
    );
    expect(await linesOf(many, "taken-out")).toEqual([[6]]);
  });

  it("warns of the present date only where the draw that has none asks for it (#3137)", async () => {
    const dated = (starts: string) =>
      define(`{ day: ${text} }`, `{ day: "${starts}" }`).replace(
        "() => <p>a</p>",
        "({ day }) => <p>{(day ? new Date(day) : new Date()).getFullYear()}</p>",
      );
    expect(await setUp().check(dated("2026-01-01"))).toMatchObject({
      status: "passed",
      warnings: [{ code: "clock", line: 6, when: "emptied" }],
    });
    // Empty as it starts, it asks at once.
    const [warning] = await setUp()
      .check(dated(""))
      .then((answer) => (answer.status === "passed" ? answer.warnings : []));
    expect(warning).toEqual({ code: "clock", line: 6 });
  });

  it("says a clock once: not again for an effect that reads it too (#3184)", async () => {
    const counting = (draws: string, more = "") =>
      `import { useEffect, useState } from "react";\n${define().replace(
        "() => <p>a</p>",
        `() => {
    const [left, setLeft] = useState(${draws});
    useEffect(() => { const id = setInterval(() => setLeft(Date.now()), 1000); return () => clearInterval(id); });
    ${more}
    return <p>{left}</p>;
  }`,
      )}`;
    const warned = async (source: string) => {
      const answer = await setUp().check(source);
      return answer.status === "passed"
        ? answer.warnings.map(({ code, line }) => [code, line])
        : [];
    };
    const other = "useEffect(() => { document.title = 'a'; });";
    expect(await warned(counting("Date.now()"))).toEqual([["clock", 8]]);
    // Its own mistake still is one.
    expect(await warned(counting("Date.now()", other))).toEqual([
      ["clock", 8],
      ["effect", 10],
    ]);
    // Nothing drawn asked for it, so the effect is what's said.
    expect(await warned(counting("0"))).toEqual([["effect", 9]]);
  });

  it("says a date asked for at once is, though that draw threw and a later one didn't (#3137)", async () => {
    const throws = define(`{ day: ${text} }`, '{ day: "a" }').replace(
      "() => <p>a</p>",
      "({ day }) => { const now = Date.now(); if (day) throw new Error('No'); return <p>{now}</p>; }",
    );
    const answer = await setUp().check(throws);
    expect(answer.status === "refused" && answer.problems).toEqual([
      expect.objectContaining({ code: "threw", line: 6 }),
      { code: "clock", line: 6 },
    ]);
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

describe("the draws of a check (C8, #2166)", () => {
  it("draws it as it starts, turned over and emptied, each once if it's the same", async () => {
    const { check, views } = setUp();
    await check(define());
    await check(withParts("<p>{title}a</p>"));

    const drawn = views.map(({ tryOut }) => tryOut.mock.calls.map(([{ values }]) => values));
    expect(drawn).toEqual([
      [{}],
      [
        { title: "Hi", photo: false, go: false },
        { title: "Hi", photo: true, go: true },
        { title: "", photo: false, go: false },
      ],
    ]);
  });

  it("says when a mistake only shows with other values", async () => {
    const source = define(
      list(`a: ${text}`, '{ a: "" }'),
      '{ rows: [{ id: "1", a: "Hi" }] }',
    ).replace("() => <p>a</p>", "({ rows }) =>\n <p>{rows[0].a}</p>");
    const answer = await setUp().check(source);

    expect(answer).toMatchObject({
      status: "refused",
      problems: [{ code: "threw", line: 7, when: "emptied" }],
    });
    expect(problemWords({ code: "threw", when: "emptied" })).toMatch(
      /names\. This happens once its lists and texts are empty\.$/,
    );
  });

  it("says nothing of an attribute a text with nothing in it yet leaves empty", async () => {
    const source = withParts("<section title={title}><time dateTime={title}>a</time></section>");
    expect(await setUp().check(source)).toMatchObject({ status: "passed", warnings: [] });
  });

  it("lets one with nothing in its fields show nothing, but not a new one", async () => {
    const { check } = setUp();
    expect(await check(withParts("title && <p>{title}</p>"))).toMatchObject({ warnings: [] });
    // A picture nobody has chosen is nothing to see, and one that's chosen is.
    expect(await check(withParts("<Picture value={photo} />"))).toMatchObject({ warnings: [] });
    expect(await check(withParts("go && null"))).toMatchObject({ problems: [{ code: "empty" }] });
  });

  it("stops at the first draw that hangs, and says which it was", async () => {
    const { check, views } = setUp({ lost: "timeout", lostAt: 2 });
    expect(await check(withParts("<p>{title}</p>"))).toEqual({
      status: "refused",
      problems: [{ code: "timeout", when: "turned" }],
    });
    expect(views[0]?.tryOut).toHaveBeenCalledTimes(2);
    expect(views[0]?.end).toHaveBeenCalledOnce();
  });

  it("gives no verdict when what it drew can't be read, or it's closed meanwhile", async () => {
    const unread = setUp({ checkTried: async () => undefined });
    expect(await unread.check(define())).toEqual({ status: "failed", reason: "unknown" });

    const closed = setUp({
      checkTried: async () => {
        closed.stop();
        return [];
      },
    });
    expect(await closed.check(define())).toEqual({ status: "failed", reason: "closed" });
  });

  it("refuses one that shows something only once it's emptied", async () => {
    const answer = await setUp().check(withParts("!title && <p>None</p>"));
    expect(answer).toEqual({ status: "refused", problems: [{ code: "empty" }] });
  });

  it("names a web address a style only loads as it's drawn, in quotes or not", async () => {
    for (const quote of ["", "'", '\\"']) {
      const at = `const at = "url(${quote}" + ["https:", "", "x.test", "a.png"].join("/") + "${quote})";\n`;
      const source = at + drawing("<div style={{ backgroundImage: at }}>a</div>");
      expect(await setUp().check(source)).toMatchObject({
        status: "refused",
        problems: [
          { code: "address", name: "https://x.test/a.png" },
          { code: "taken-out", name: "style" },
        ],
      });
    }
  });

  it("names a web address that only reaches a tag as it's drawn", async () => {
    const parts = 'const at = ["https:", "", "x.test", "a.png?b=1&c=2"].join("/");\n';
    const source = parts + drawing("<div>a<img src={at} /><a href={at}>b</a></div>");
    expect(await setUp().check(source)).toEqual({
      status: "refused",
      problems: [{ code: "address", name: "https://x.test/a.png?b=1&c=2" }],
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
    "progress-put-right",
    "tabindex-put-right",
  ])("passes one an AI wrote with nothing named: %s", async (name) => {
    expect(await setUp().check(trialAnswer(name))).toMatchObject({
      status: "passed",
      warnings: [],
    });
  });

  it.each([
    ["progress", { code: "taken-out", name: "<progress>", line: 40 }],
    ["tabindex", { code: "taken-out", name: "tabindex", line: 49, alsoOn: [57], guessed: true }],
  ])("passes one an AI wrote, naming the one thing it loses: %s", async (name, warning) => {
    expect(await setUp().check(trialAnswer(name))).toMatchObject({
      status: "passed",
      warnings: [warning],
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
    const { check, stop, views, compile, holdNext } = setUp();
    // Held, or it can be done before anyone looks, and the second under way.
    const held = holdNext("read");
    const asked = [check(define()), check(define())];
    await held.reached;
    expect(views).toHaveLength(1);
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
    for (const lostAt of [undefined, 1]) {
      const { check } = setUp({ lost: "broken", quits: true, ...(lostAt && { lostAt }) });
      expect(await check(define())).toEqual({ status: "failed", reason: "closed" });
    }
    // Its worker goes with it too.
    const read = setUp({
      checkTried: async () => {
        read.quit();
        return undefined;
      },
    });
    expect(await read.check(define())).toEqual({ status: "failed", reason: "closed" });
  });

  describe("one that's cancelled (#3157)", () => {
    const CLOSED = { status: "failed", reason: "closed" };

    it("never starts while it waits its turn, and the one before it goes on", async () => {
      const held = Promise.withResolvers<Compiled>();
      const { check, compile } = setUp();
      compile.mockImplementationOnce(() => held.promise);
      const first = check(define());
      const cancel = new AbortController();
      const second = check(define("[]"), cancel.signal);
      cancel.abort();
      expect(await second).toEqual(CLOSED);
      held.resolve(compiledHere(define()));
      expect(await first).toMatchObject({ status: "passed" });
      expect(compile).toHaveBeenCalledOnce();
      // Nor one that was cancelled before it was asked for.
      expect(await check(define(), AbortSignal.abort())).toEqual(CLOSED);
      expect(compile).toHaveBeenCalledOnce();
    });

    it("leaves a compile that hangs, and the next one is checked meanwhile", async () => {
      const { check, compile, views } = setUp();
      compile.mockImplementationOnce(() => new Promise(() => undefined));
      const cancel = new AbortController();
      const first = check(define(), cancel.signal);
      await expect.poll(() => compile.mock.calls.length).toBe(1);
      const second = check(define());
      cancel.abort();
      expect(await first).toEqual(CLOSED);
      expect(await second).toMatchObject({ status: "passed" });
      // No second try, and no view, for the first.
      expect(compile).toHaveBeenCalledTimes(2);
      expect(views).toHaveLength(1);
    });

    it.each(["read", "tryOut"] as const)("ends its view, once, at its %s", async (step) => {
      const { check, stop, views, holdNext } = setUp();
      // Each order, as when the site closes with the dialog open.
      for (const ends of [["cancel"], ["stop"], ["cancel", "stop"], ["stop", "cancel"]]) {
        const cancel = new AbortController();
        const held = holdNext(step);
        const first = check(define(), cancel.signal);
        await held.reached;
        for (const each of ends) each === "stop" ? stop() : cancel.abort();
        const second = check(define());
        expect(await first).toEqual(CLOSED);
        expect(await second).toMatchObject({ status: "passed" });
        expect(views.at(-2)?.end).toHaveBeenCalledOnce();
      }
    });

    it("leaves what reads its drawing, and the next one's is read once that has ended", async () => {
      const first = Promise.withResolvers<undefined>();
      const reads: string[] = [];
      const { check, views } = setUp({
        checkTried: async (job) => {
          reads.push(job.source);
          return reads.length === 1 ? first.promise : checkedHere(job);
        },
      });
      const cancel = new AbortController();
      const asked = check(define(), cancel.signal);
      await expect.poll(() => reads.length).toBe(1);
      cancel.abort();
      expect(await asked).toEqual(CLOSED);

      // Another that's cancelled as it waits to be read never is.
      const between = new AbortController();
      const waits = check(drawing("<i>b</i>"), between.signal);
      await expect.poll(() => views[1]?.tryOut.mock.calls.length).toBe(1);
      const next = check(drawing("<i>c</i>"));
      between.abort();
      expect(await waits).toEqual(CLOSED);
      await expect.poll(() => views[2]?.tryOut.mock.calls.length).toBe(1);
      expect(reads).toHaveLength(1);

      first.resolve(undefined);
      expect(await next).toMatchObject({ status: "passed" });
      expect(reads).toEqual([define(), drawing("<i>c</i>")]);
    });

    it("gives no verdict when it comes as the last step ends", async () => {
      const cancel = new AbortController();
      const { check } = setUp({
        checkTried: async () => {
          cancel.abort();
          return [];
        },
      });
      expect(await check(define(), cancel.signal)).toEqual(CLOSED);
    });
  });

  describe("its types (#2167)", () => {
    const never = () => new Promise<never>(() => undefined);
    /** Draws a name nothing has, on line 6, where the other draws never come to it. */
    const unknown = drawing("<p>a{false && nope}</p>");
    const NOPE = { code: "type-unknown", name: "nope", line: 6 };

    it("are checked for nobody who doesn't ask, whose answer is as it was", async () => {
      const { check, typeCheck } = setUp();
      const answer = await check(unknown);
      expect(answer).toMatchObject({ status: "passed", warnings: [] });
      expect(answer).not.toHaveProperty("types");
      expect(typeCheck.check).not.toHaveBeenCalled();
    });

    it("are told with what else is wrong with it", async () => {
      const answer = await setUp().check(`${unknown}\nfetch("/a")`, undefined, "with-check");
      expect(answer).toEqual({
        status: "refused",
        problems: [{ code: "network", name: "fetch", line: 8 }, NOPE],
      });
    });

    it("find what the draws do by the same names, so each is told once", async () => {
      const source = define(
        `{ title: ${text}, rows: { kind: "list", label: "R", itemLabel: "I", fields: { name: ${text} }, defaults: { name: "a" } } }`,
        '{ title: "a", rows: [{ id: "1", name: "a" }] }',
      ).replace(
        "() => <p>a</p>",
        `(v) => <div>a{v.titel}
          {v.rows.map((row) => <p key={row.id}>{row.nmae}</p>)}
          <RichText value={undefined} size={1} />
          <Picture /></div>`,
      );
      const withHelpers = `import { Picture, RichText } from "@webforge/component";\n${source}`;
      const answer = await setUp().check(withHelpers, undefined, "with-check");
      const told = answer.status === "passed" ? answer.warnings : [];
      expect(told.map(({ code, field, name, line }) => [code, field, name, line])).toEqual([
        ["no-such-field", undefined, "titel", 7],
        ["no-such-field", "rows", "nmae", 8],
        ["no-such-option", "RichText", "size", 9],
        ["option-needed", "Picture", "value", 10],
      ]);
    });

    it("are said not to have been checked, and the rest is told all the same", async () => {
      const passed = setUp({ typesOf: async () => undefined });
      expect(await passed.check(unknown, undefined, "with-check")).toMatchObject({
        status: "passed",
        warnings: [],
        types: "unchecked",
      });
      expect(await passed.check(`${define()}\nfetch("/a")`, undefined, "with-check")).toEqual({
        status: "refused",
        problems: [{ code: "network", name: "fetch", line: 8 }],
        types: "unchecked",
      });
      expect(await passed.check(unknown, undefined, "only")).toEqual({
        status: "read",
        problems: [],
        types: "unchecked",
      });
    });

    it("are said not to have been checked where only TypeScript can't take its description", async () => {
      // Its kind is any text at all to TypeScript, and "text" as it runs.
      const source = unknown
        .replace("export default", `const shared = ${text};\nexport default`)
        .replace("fields: {}", "fields: { title: shared }")
        .replace("defaults: {}", 'defaults: { title: "a" }')
        .replace("<p>a", "<p>{title}")
        .replace("render: ()", "render: ({ title })");
      expect(await setUp().check(source, undefined, "with-check")).toMatchObject({
        status: "passed",
        warnings: [{ code: "type-unknown", name: "nope" }],
        types: "unchecked",
      });
    });

    it.each(["with-check", "only"] as const)(
      "aren't waited for where the code can't be read, nor once it's cancelled: %s",
      async (types) => {
        const { check } = setUp({ typesOf: never });
        expect(await check("\nexport default (", undefined, types)).toMatchObject({
          problems: [{ code: "syntax", line: 2 }],
        });
        const cancel = new AbortController();
        const asked = check(define(), cancel.signal, types);
        await new Promise((resolve) => setTimeout(resolve, 200));
        cancel.abort();
        expect(await asked).toEqual({ status: "failed", reason: "closed" });
      },
    );

    it("asked for alone, run none of the code, and give no verdict", async () => {
      const { check, views } = setUp();
      const only = (source: string) => check(source, undefined, "only");
      expect(await only(define())).toEqual({ status: "read", problems: [] });
      expect(await only(unknown)).toEqual({ status: "read", problems: [NOPE] });
      expect(await only(`while (true);\n${define()}`)).toMatchObject({ status: "read" });
      expect(await only(`${define()}\nfetch("/a")`)).toEqual({
        status: "read",
        problems: [{ code: "network", name: "fetch", line: 8 }],
      });
      // Nothing else has read its description.
      const wrong = define(`{ title: ${text} }`, "{ title: 1 }");
      expect(await only(wrong)).toMatchObject({
        status: "read",
        problems: [{ code: "type-other", line: expect.any(Number) }],
      });
      expect(views).toHaveLength(0);
    });

    it("asked for alone, wait for no other check's turn", async () => {
      const { check, holdNext, stop } = setUp();
      const held = holdNext("read");
      const first = check(define());
      await held.reached;
      expect(await check(unknown, undefined, "only")).toEqual({ status: "read", problems: [NOPE] });
      stop();
      await first;
    });

    it.each(codes.filter((code) => !BROKEN[code].typed))(
      "can be turned off by the code, and nothing else can: %s",
      async (code) => {
        const { source, setUp: how } = BROKEN[code];
        const answer = await setUp(how).check(`// @ts-nocheck\n${source}`, undefined, "with-check");
        const told =
          answer.status === "refused"
            ? answer.problems
            : answer.status === "passed"
              ? answer.warnings
              : [];
        expect(told.map((problem) => problem.code)).toEqual([code]);
      },
    );
  });

  it("starts nothing once Webforge is closing", async () => {
    const { check, quit, compile } = setUp();
    quit();
    expect(await check(define())).toEqual({ status: "failed", reason: "closed" });
    expect(compile).not.toHaveBeenCalled();
  });
});
