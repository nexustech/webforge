import { CompletionContext } from "@codemirror/autocomplete";
import { htmlLanguage } from "@codemirror/lang-html";
import { javascriptLanguage } from "@codemirror/lang-javascript";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { htmlSiteCompletion, scriptSiteCompletion, unclosedTags } from "./html-language.js";

const NAMES = { variables: [], classes: ["hero", "btn"], ids: ["hours", "prices"] };

/** What's suggested at the `|` in `code`, and the text it would take the place of. */
function suggested(language: "html" | "script", code: string, explicit = false) {
  const at = code.indexOf("|");
  const doc = code.replace("|", "");
  const parser = (language === "html" ? htmlLanguage : javascriptLanguage).parser;
  const complete = language === "html" ? htmlSiteCompletion : scriptSiteCompletion;
  const found = complete(
    () => NAMES,
    () => parser.parse(doc),
  )(new CompletionContext(EditorState.create({ doc }), at, explicit));
  return found === null
    ? null
    : { names: found.options.map((each) => each.label), typed: doc.slice(found.from, at) };
}

describe("suggestions in HTML (#1223)", () => {
  const classes = (typed: string) => ({ names: ["hero", "btn"], typed });
  const anchors = (typed: string) => ({ names: ["hours", "prices"], typed });

  it.each([
    ['<div class="he|"></div>', classes("he")],
    ['<div class="card he|"></div>', classes("he")],
    // Still being written: nothing closes it yet.
    ['<div class="he|', classes("he")],
    ["<div CLASS='he|'></div>", classes("he")],
    ['<a href="#|">', anchors("")],
    ['<a href="#ho|">Hours</a>', anchors("ho")],
    // Another page's, an address, another attribute, and the text.
    ['<a href="about.html#ho|">', null],
    ['<a href="https://example.com|">', null],
    ['<div id="he|">', null],
    ['<div cla|ss="hero">', null],
    ["<p>he|</p>", null],
    ['<div class="|">', null],
  ])("%s", (code, expected) => {
    expect(suggested("html", code)).toEqual(expected);
  });

  it("lists every class when asked for, with nothing typed", () => {
    expect(suggested("html", '<div class="|">', true)).toEqual(classes(""));
  });

  it.each([
    ['document.querySelector(".he|")', classes("he")],
    ["document.querySelector('.card .he|')", classes("he")],
    ["`#ho|`", anchors("ho")],
    // A sentence's end, and a property.
    ['alert("Saved.|")', null],
    ["document.he|", null],
  ])("in a script, %s", (code, expected) => {
    expect(suggested("script", code)).toEqual(expected);
  });
});

describe("unclosedTags (#1223)", () => {
  it.each([
    ["<div>Sale", ["<div>"]],
    ["<div><b>Sale</div>", ["<b>"]],
    ['<DIV class="a">Sale', ['<DIV class="a">']],
    ["<section><div></section>", ["<div>"]],
    ["<script>let a = 1;", ["<script>"]],
    ["<svg><path d='M0'></svg>", ["<path d='M0'>"]],
    // Closed, or closing by themselves.
    ["<div>Sale</div>", []],
    ["<img src='a.png'><br><input><hr>", []],
    ["<svg><path d='M0'/></svg>", []],
    // Crossed: the one still open as another closes.
    ["<b><i>Sale</b></i>", ["<i>"]],
    // HTML lets these stay open.
    ["<ul><li>One<li>Two</ul><p>Three", []],
    ["<table><tr><td>1<td>2</table>", []],
    ["<select><option>A<option>B</select>", []],
    // Closed in another piece of code, or still being typed.
    ["</div>", []],
    ["<div cla", []],
    ["<!-- <div> -->", []],
  ])("%s", (html, tags) => {
    const marks = unclosedTags(html, htmlLanguage.parser.parse(html));
    expect(marks.map(({ from, to }) => html.slice(from, to))).toEqual(tags);
    expect(marks.every((each) => each.severity === "warning")).toBe(true);
  });

  it("names the tag", () => {
    const [mark] = unclosedTags("<div>", htmlLanguage.parser.parse("<div>"));
    expect(mark?.message).toBe(
      "This <div> isn't closed in this code, or is closed in the wrong place.",
    );
  });

  it("marks the first hundred only", () => {
    const html = "<div>".repeat(150);
    expect(unclosedTags(html, htmlLanguage.parser.parse(html))).toHaveLength(100);
  });
});
