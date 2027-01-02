import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_SOURCE_MAX, type ComponentProblem } from "@webforge/model";
import { gatherTypeFiles } from "@webforge/tools/type-files";
import { beforeAll, describe, expect, it } from "vitest";
import { createTypeCheck } from "./check-types.js";
import { trialAnswer } from "./testing.js";

// The type check of a site's own component (#2167), with the texts the app ships: what each mistake
// is told as, and that TypeScript never reaches the disk.

const ROOT = join(import.meta.dirname, "../../..");

let check: ReturnType<typeof createTypeCheck>;
beforeAll(() => {
  check = createTypeCheck(gatherTypeFiles(ROOT).types);
});

/** What's said of `source`: in its code, and in its description. */
function checked(source: string) {
  const answer = check(source);
  if (answer === undefined) throw new Error("TypeScript can't read it");
  return answer;
}

const FIELDS = `{
    title: { kind: "text", label: "Title" },
    tone: { kind: "select", label: "Tone", options: [{ value: "plain", label: "Plain" }, { value: "brand", label: "Brand" }] },
    blurb: { kind: "richtext", label: "Blurb" }, photo: { kind: "media", label: "Photo" }, on: { kind: "toggle", label: "On" },
    rows: { kind: "list", label: "Rows", itemLabel: "Row", fields: { name: { kind: "text", label: "Name" } }, defaults: { name: "x" } },
  }`;
const DEFAULTS = '{ title: "A", tone: "plain", blurb: "<p>x</p>", on: true, rows: [] }';

/** A component whose `render` is `render`, on line 10, after `before`, on line 2. */
const component = (render: string, { before = "", fields = FIELDS, defaults = DEFAULTS } = {}) =>
  `import { Carousel, defineCustomComponent, Link, Picture, RichText } from "@webforge/component";
${before}
export default defineCustomComponent({ label: "Card", place: "section", fields: ${fields},
  defaults: ${defaults},
  render: ${render},
});
void [Carousel, Link, Picture, RichText];`;

const LINE = component("RENDER").slice(0, component("RENDER").indexOf("RENDER")).split("\n").length;

/** Each problem in the code of a component whose `render` is `render`, without TypeScript's words. */
const found = (render: string, more?: Parameters<typeof component>[1]) =>
  checked(component(render, more)).found.map(({ details: _, ...problem }) => problem);

describe("what TypeScript finds in a component's code (#2167)", () => {
  it("is nothing in a sound one, whatever it's made of", () => {
    expect(
      checked(
        component(
          `({ title, tone, blurb, photo, on, rows }) => (
    <section className={tone === "brand" ? "a" : "b"} hidden={!on}>
      <h2>{title.toUpperCase()}</h2><RichText value={blurb} /><Picture value={photo} className="c" />
      {rows.map((row) => <p key={row.id}>{row.name}{at(row.name)}</p>)}
    </section>)`,
          {
            before:
              "const at = (x) => { try { return window.scrollY + x; } catch (e) { return e.message; } };",
          },
        ),
      ),
    ).toEqual({ found: [], inDescription: [] });
  });

  it.each<[string, string, Omit<ComponentProblem, "line">]>([
    [
      "a field that isn't there",
      "({ titel }) => <p>{titel}</p>",
      { code: "no-such-field", name: "titel" },
    ],
    [
      "one read from the values",
      "(v) => <p>{v.titel}</p>",
      { code: "no-such-field", name: "titel" },
    ],
    [
      "one of a list's items",
      "({ rows }) => <>{rows.map((row) => <p key={row.id}>{row.nmae}</p>)}</>",
      { code: "no-such-field", field: "rows", name: "nmae" },
    ],
    [
      "a choice that isn't one",
      '({ tone }) => <p>{tone === "brnd" ? 1 : 2}</p>',
      { code: "type-choice", field: "tone", name: "brnd" },
    ],
    [
      "one under another name",
      '({ tone: colour }) => <p>{"brnd" !== (colour) ? 1 : 2}</p>',
      { code: "type-choice", field: "tone", name: "brnd" },
    ],
    [
      "one in a switch",
      '(v) => { switch (v.tone) { case "brnd": return <p />; default: return <b />; } }',
      { code: "type-choice", field: "tone", name: "brnd" },
    ],
    [
      // It's a choice: what's wrong is where it's asked about.
      "a choice already ruled out",
      '({ tone }) => <p>{tone === "brand" ? 1 : tone === "brand" ? 2 : 3}</p>',
      { code: "type-other" },
    ],
    ["a name nothing has", "() => <p>{subtitle}</p>", { code: "type-unknown", name: "subtitle" }],
    // A browser has one of its own, so nobody hears of it otherwise.
    ["a name only a browser has", "() => <p>{name}</p>", { code: "type-unknown", name: "name" }],
    [
      "an option a helper hasn't got",
      "({ photo }) => <Picture value={photo} size={1} />",
      { code: "no-such-option", field: "Picture", name: "size" },
    ],
    [
      "one it needs",
      "() => <RichText />",
      { code: "option-needed", field: "RichText", name: "value" },
    ],
    [
      "a value it can't use",
      "({ title }) => <Picture value={title} />",
      { code: "type-value", field: "Picture", name: "value" },
    ],
    [
      "one a plain tag can't",
      "({ photo }) => <img src={photo} />",
      { code: "type-value", field: "img", name: "src" },
    ],
    ["rich text printed", "({ blurb }) => <p>{blurb}</p>", { code: "type-other" }],
    ["what a value can't do", "({ on }) => <p>{on.toUpperCase()}</p>", { code: "type-other" }],
  ])("is told of %s", (_, render, problem) => {
    expect(found(render)).toEqual([{ ...problem, line: LINE }]);
  });

  it("is told of a component's own parts as of the helpers", () => {
    const before = "const Row = ({ text }: { text: string }) => <p>{text}</p>;";
    expect(found("() => <Row txt='a' text='b' />", { before })).toEqual([
      { code: "no-such-option", field: "Row", name: "txt", line: LINE },
    ]);
  });

  it("is told only of what a tag isn't given, however it's given the rest", () => {
    const before =
      "const Box = (p: { children: any; a: string; b: string }) => <p>{p.a}{p.b}{p.children}</p>;";
    const needsB = [{ code: "option-needed", field: "Box", name: "b", line: LINE }];
    expect(found('() => <Box a="1" key="k"><b /></Box>', { before })).toEqual(needsB);
    expect(found('() => <Box {...{ a: "1", children: 1 }} />', { before })).toEqual(needsB);
    // Given, and wrong: TypeScript's own words say how.
    expect(found("() => <Picture {...{ value: 1 }} />")).toEqual([
      { code: "type-other", line: LINE },
    ]);
  });

  it("is the code's, and not the description's, in a render whose name is quoted", () => {
    const quoted = component("() => <p>{nope}</p>").replace("render:", '"render":');
    expect(checked(quoted)).toMatchObject({
      found: [{ code: "type-unknown", name: "nope" }],
      inDescription: [],
    });
  });

  it("names each line of a mistake made twice", () => {
    expect(found("(v) => <p>{v.titel}\n{v.titel}</p>")).toEqual([
      { code: "no-such-field", name: "titel", line: LINE, alsoOn: [LINE + 1] },
    ]);
  });

  it("has TypeScript's words only where the check has none of its own", () => {
    const render = "({ on, titel }) => <p>{on.toUpperCase()}{titel}</p>";
    expect(checked(component(render)).found.map(({ code, details }) => [code, details])).toEqual(
      expect.arrayContaining([
        ["type-other", expect.stringContaining("toUpperCase")],
        ["no-such-field", undefined],
      ]),
    );
  });

  it.each([
    ["a list filled later", "() => { const a = []; a.push(<b key='1' />); return <p>{a}</p>; }"],
    ["a null that's set later", "({ on }) => { let a = null; if (on) a = <b />; return a; }"],
    ["a list in an object", "({ title }) => { const a = { b: [] }; a.b.push(title); return a.b; }"],
    [
      "a state that starts empty",
      "() => { const [a, set] = useState([]); return <p onClick={() => set([...a, 1])}>{a.map((b) => b.name)}</p>; }",
    ],
    ["an option left out of an untyped part", "({ title }) => <Part title={title}><b /></Part>"],
    ["an argument left out of an untyped function", "({ title }) => <p>{join(title)}</p>"],
  ])("is nothing in sound code without types: %s", (_, render) => {
    const before = `import { useState } from "react"; const join = (a, b) => b ? a + b : a; function Part({ title, big, children }) { return <p>{big}{title}{children}</p>; }`;
    expect(checked(component(render, { before }))).toEqual({ found: [], inDescription: [] });
  });

  it("is told of a name nothing has, put in a list that starts empty", () => {
    expect(found("() => { const a = { b: [] }; a.b.push(nope); return a.b; }")).toEqual([
      { code: "type-unknown", name: "nope", line: LINE },
    ]);
  });

  it("is told of an argument left out that the function has a type for", () => {
    const before = "const join = (a: string, b: string) => a + b;";
    expect(found("({ title }) => <p>{join(title)}</p>", { before })).toEqual([
      { code: "type-other", line: LINE },
    ]);
  });

  it("leaves a plain tag's own attributes to React", () => {
    expect(found('() => <p class="a" style="color: red" tabIndex="0">a</p>')).toEqual([]);
  });

  it("is silent of what the code tells it to ignore, and of a module that can't be imported", () => {
    expect(found("() => <p>{nope}</p>", { before: "// @ts-nocheck" })).toHaveLength(1);
    expect(checked(`// @ts-nocheck\n${component("() => <p>{nope}</p>")}`).found).toEqual([]);
    expect(found("() => (\n// @ts-ignore\n<p>{nope}</p>)")).toEqual([]);
    expect(found("() => (\n// @ts-expect-error\n<p>a</p>)")).toEqual([]);
    expect(found("() => <p>{fs}</p>", { before: 'import fs from "fs";' })).toEqual([]);
  });
});

describe("a component's description (#2167)", () => {
  it.each([
    ["a default that isn't a choice", { defaults: DEFAULTS.replace('"plain"', '"blue"') }],
    ["a default of another kind", { defaults: DEFAULTS.replace("true", '"yes"') }],
    ["a default that's missing", { defaults: DEFAULTS.replace('title: "A", ', "") }],
    ["a kind there isn't", { fields: FIELDS.replace('"toggle"', '"colour"') }],
  ])("is told of apart, and hides what it makes of the code: %s", (_, more) => {
    const { found, inDescription } = checked(component("({ titel }) => <p>{titel}</p>", more));
    expect(found).toEqual([]);
    expect(inDescription).toMatchObject([{ code: "type-other" }]);
  });

  it("hides no name nothing has", () => {
    const fields = FIELDS.replace('"toggle"', '"colour"');
    expect(found("({ titel }) => <p>{titel}{nope}</p>", { fields })).toEqual([
      { code: "type-unknown", name: "nope", line: LINE },
    ]);
  });
});

describe("code from elsewhere (#2167)", () => {
  it("is sound: the contract's own example", () => {
    const contract = readFileSync(join(ROOT, "packages/component/src/contract.d.ts"), "utf8");
    const example = /```tsx\r?\n([\s\S]*?)```/.exec(contract)?.[1]?.replaceAll(/^ \* ?/gm, "");
    expect(example).toContain("defineCustomComponent");
    expect(checked(example ?? "")).toEqual({ found: [], inDescription: [] });
  });

  it.each([
    "carousel",
    "larger-pictures",
    "note",
    "progress",
    "progress-put-right",
    "tabindex",
    "tabindex-put-right",
    "table",
    "tabs",
    "weddings",
  ])("has no false alarm in what an AI wrote: %s", (name) => {
    const { found, inDescription } = checked(trialAnswer(name));
    expect(found).toEqual([]);
    // A field called `note`, which is Webforge's own word: the check without types says so too.
    expect(inDescription.length).toBe(name === "note" ? 1 : 0);
  });
});

describe("code TypeScript can't read, or that asks for more (#2167)", () => {
  it("has its first mistake told, and nothing guessed of the rest", () => {
    expect(checked("export default (\nconst a = nope;").found).toMatchObject([
      { code: "type-other", line: 2 },
    ]);
  });

  it("is refused when it's too long or nested too deep, and the next one is checked", () => {
    expect(check("a".repeat(COMPONENT_SOURCE_MAX + 1))).toBeUndefined();
    expect(check(`export default ${"[".repeat(20_000)}${"]".repeat(20_000)}`)).toBeUndefined();
    expect(found("() => <p>{nope}</p>")).toEqual([
      { code: "type-unknown", name: "nope", line: LINE },
    ]);
  });

  // Each names a file that's there, and that TypeScript would read if it could.
  const here = import.meta.filename.replaceAll("\\", "/");
  it.each([
    here,
    here.replace(/^[A-Z]:/i, "//localhost/c$"),
    `file:///${here}`,
    "/etc/passwd",
    "../../package.json",
  ])("is given no file of this computer's: %s", (path) => {
    const answer = checked(`/// <reference path="${path}" />
/// <reference types="node" />
/// <reference lib="dom" />
import * as file from "${path}";
// Whatever is asked of a module that wasn't read is fine, and the names it'd give aren't there.
file.nope.nope;
${component("() => <p>{Buffer}{alert}</p>")}`);
    expect(answer.found.map(({ code, name }) => [code, name])).toEqual([
      ["type-unknown", "Buffer"],
      ["type-unknown", "alert"],
    ]);
  });
});
