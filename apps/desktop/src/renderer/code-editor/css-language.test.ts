import { CompletionContext } from "@codemirror/autocomplete";
import { css, cssLanguage } from "@codemirror/lang-css";
import { htmlLanguage } from "@codemirror/lang-html";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import type { SiteDoc } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { cssMarks, cssSiteCompletion } from "./css-language.js";
import { type CodeChecks, refusedMarks } from "./marks.js";
import type { SiteNames } from "./site-names.js";

const data: SiteNames = {
  variables: ["--color-primary", "--radius-box"],
  classes: ["hero", "btn"],
  ids: ["hours"],
};

/** What completion offers with the caret at `|` in `text`. */
function complete(text: string) {
  const pos = text.indexOf("|");
  const state = EditorState.create({ doc: text.replace("|", ""), extensions: [css()] });
  // The whole tree, however long parsing takes: `syntaxTree` gives what the parser reached in its
  // time slice, which a busy machine shortens (#1052).
  const source = cssSiteCompletion(
    () => data,
    (context) =>
      ensureSyntaxTree(context.state, context.state.doc.length, 60_000) ??
      syntaxTree(context.state),
  );
  const result = source(new CompletionContext(state, pos, true));
  return result === null
    ? null
    : { from: result.from, labels: result.options.map((option) => option.label) };
}

describe("cssSiteCompletion (CT-8, 6.8)", () => {
  it("offers the theme's variables inside var(", () => {
    expect(complete(".a { color: var(--co| }")).toEqual({
      from: ".a { color: var(".length,
      labels: ["--color-primary", "--radius-box"],
    });
  });

  it("offers the site's classes and anchors in a selector, not in declarations", () => {
    expect(complete(".he|")?.labels).toEqual(["hero", "btn"]);
    expect(complete("#ho|")?.labels).toEqual(["hours"]);
    expect(complete(".a { color: #ff| }")).toBeNull();
  });

  it.each([
    ['<div style="color:#f|">', null],
    ['<div style="opacity:.5|">', null],
    ["<div style='color: red; background:#h|'>", null],
    // Still being written.
    ['<div style="color:#f|', null],
    ["<style>#ho|</style>", ["hours"]],
    ["<style>.a { color: #f| }</style>", null],
  ])("in HTML, %s (#1223)", (code, expected) => {
    const at = code.indexOf("|");
    const doc = code.replace("|", "");
    const source = cssSiteCompletion(
      () => data,
      () => htmlLanguage.parser.parse(doc),
    );
    const found = source(new CompletionContext(EditorState.create({ doc }), at, true));
    expect(found?.options.map((each) => each.label) ?? null).toEqual(expected);
  });
});

/** What the editor marks in the stylesheet `css`, in order. */
const marksOf = (css: string, checks: CodeChecks) =>
  [
    ...cssMarks(css, cssLanguage.parser.parse(css), checks),
    ...refusedMarks(css, "css", checks),
  ].sort((a, b) => a.from - b.from);

describe("cssMarks and refusedMarks (CT-8)", () => {
  const site: SiteDoc = starterSite();
  const lint = (text: string, used = { classes: new Set(["hero"]), ids: new Set<string>() }) =>
    marksOf(text, {
      site,
      variables: ["--color-primary"],
      used,
      allowed: { allowed: [], kept: [] },
      components: CATALOGUE,
    }).map((each) => ({
      text: text.slice(each.from, each.to),
      severity: each.severity,
      message: each.message,
    }));

  it("finds unknown variables, files from other websites and rules that match nothing", () => {
    expect(
      lint(
        [
          ":root { --brand: red; }",
          ".hero { color: var(--color-primary); background: var(--brand); }",
          ".hero { border-color: var(--colour-primary); }",
          ".heor { background: url(https://img.example.com/a.jpg); }",
        ].join("\n"),
      ),
    ).toEqual([
      {
        text: "--colour-primary",
        severity: "warning",
        message: "The theme has no variable “--colour-primary”.",
      },
      { text: ".heor", severity: "info", message: "Nothing on your site has this class or id." },
      {
        text: "https://img.example.com/a.jpg",
        severity: "error",
        message: expect.stringContaining("another website"),
      },
    ]);
  });

  it.each([
    ["https://cdn.example.com/a.js", "html", /Site Check can keep a copy/],
    ["https://cdn.example.com/a.js", "javascript", /allow its address in Settings/],
    // Settings take only https:// addresses, so allowing it is no way out.
    ["http://cdn.example.com/a.js", "html", /Change http:\/\/ to https:\/\/, or remove it\.$/],
    [
      "HTTP://cdn.example.com/a.js",
      "javascript",
      /Change http:\/\/ to https:\/\/, or remove it\.$/,
    ],
  ] as const)("says what to do about %s in %s (#1223)", (url, language, advice) => {
    const code = language === "html" ? `<script src="${url}"></script>` : `load("${url}");`;
    const marks = refusedMarks(code, language, { allowed: { allowed: [], kept: [] } });
    expect(marks.map((each) => each.message)).toEqual([expect.stringMatching(advice)]);
  });

  it("knows Tailwind's variables, --tw-*, and a variable read with a fallback", () => {
    // A look moved to CSS reads them (`text-xl`'s rule); `--text-xl` is Tailwind's, in the list.
    const moved = [
      ".heading {",
      "  font-size: var(--text-xl);",
      "  line-height: var(--tw-leading, var(--text-xl--line-height));",
      "  border-radius: var(--radius-lg, 0.5rem);",
      "}",
    ].join("\n");
    const found = marksOf(moved, {
      site,
      variables: ["--color-primary", "--text-xl", "--text-xl--line-height"],
      used: { classes: new Set(["heading"]), ids: new Set<string>() },
      allowed: { allowed: [], kept: [] },
      components: CATALOGUE,
    });

    expect(found).toEqual([]);
  });

  it("knows the text's colour a look moved to CSS reads, unless its colour has gone (#2974)", () => {
    const rule = (name: string) => `.hero { color: var(--wf-on-${name}) !important; }`;
    expect(lint(`${rule("primary-300")}\n${rule("1f6feb")}\n${rule("primary--accent")}`)).toEqual(
      [],
    );
    // On a see-through one, by all that's behind it (#3017).
    const over = "accent-800-o80--from--base-content--over--section";
    expect(lint(rule(over))).toEqual([]);
    expect(lint(rule("own-gone-o80--over--section"))).toHaveLength(1);
    expect(lint(`${rule("own-gone")}\n${rule("made-up")}`).map((each) => each.text)).toEqual([
      "--wf-on-own-gone",
      "--wf-on-made-up",
    ]);
  });

  it("finds what isn't valid CSS", () => {
    expect(lint(".hero { color: red; } }").map((each) => each.severity)).toContain("error");
  });
});
