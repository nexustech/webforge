// @vitest-environment happy-dom
import { css } from "@codemirror/lang-css";
import { syntaxTree, syntaxTreeAvailable } from "@codemirror/language";
import { forEachDiagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { DEFAULT_THEME } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { cssMarks } from "./css-language.js";
import { createEditor, type EditorOptions, marksIn } from "./editor.js";
import type { CodeChecks } from "./marks.js";
import { themeVariables } from "./site-names.js";

const data: CodeChecks = {
  site: starterSite(),
  variables: themeVariables(DEFAULT_THEME),
  allowed: { allowed: [], kept: [] },
  components: CATALOGUE,
};

describe("marksIn (#1096)", () => {
  // CodeMirror's parses stop at a time limit as well as a position: with the clock stopped, they
  // stop at the position, however busy the computer is (#1117).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("never reads the part of the stylesheet not yet parsed as invalid CSS", () => {
    // Longer than CodeMirror parses when the editor opens (its first 3,000 characters), and its
    // one mistake at the very end.
    const stylesheet = `${"@media (min-width: 48rem) {\n  #hours {\n    columns: 2;\n  }\n}\n".repeat(
      2000,
    )}.last { color: var(--nope); }\n`;
    const state = EditorState.create({ doc: stylesheet, extensions: [css()] });
    expect(syntaxTreeAvailable(state)).toBe(false);
    // Read from the tree as far as it goes, the rest is invalid: the first parse stops in a rule.
    expect(cssMarks(stylesheet, syntaxTree(state), data).map((each) => each.severity)).toContain(
      "error",
    );

    // Only the mistake at the end: found, so all of the stylesheet was read, and nothing else.
    expect(marksIn(state, "css", data).map((each) => each.severity)).toEqual(["warning"]);
  });

  it("finds what's wrong in a stylesheet", () => {
    const state = EditorState.create({ doc: ".a { color: var(--nope); }", extensions: [css()] });

    expect(marksIn(state, "css", data).map((each) => each.severity)).toEqual(["warning"]);
  });
});

describe("createEditor (#1223)", () => {
  /** An editor of `code` in the page, and the texts it reported. */
  function open(code: string, options: Partial<EditorOptions> = {}) {
    const typed: string[] = [];
    const editor = createEditor(document.body, {
      code,
      language: "css",
      attributes: { "aria-label": "Code" },
      onChange: (next) => typed.push(next),
      names: () => ({ variables: [], classes: [], ids: [] }),
      ...options,
    });
    onTestFinished(() => editor.destroy());
    const type = (insert: string) =>
      editor.view.dispatch(editor.view.state.replaceSelection(insert));
    const marked = () => {
      const marks: { text: string; message: string }[] = [];
      forEachDiagnostic(editor.view.state, ({ message }, from, to) => {
        marks.push({ text: editor.view.state.sliceDoc(from, to), message });
      });
      return marks;
    };
    return { editor, typed, type, marked };
  }

  it("says what was typed, and not what the site put in, which leaves the caret alone", () => {
    const { editor, typed, type } = open(".a {}\n.b {}");
    editor.focusAt(4);
    type("x");
    expect(typed).toEqual([".a {x}\n.b {}"]);

    editor.setCode("/* more */\n.a {x}\n.b {}");

    expect(typed).toHaveLength(1);
    expect(editor.view.state.sliceDoc(0, editor.view.state.selection.main.head)).toBe(
      "/* more */\n.a {x",
    );

    // Changed after the caret.
    editor.setCode("/* more */\n.a {x}\n.c {}");
    expect(editor.view.state.sliceDoc(0, editor.view.state.selection.main.head)).toBe(
      "/* more */\n.a {x",
    );
  });

  it("shows code with Windows line ends as it is, with no line added", () => {
    const code = "<p>\r\none\r\ntwo\r\n</p>";
    const { editor, typed } = open(code, { language: "html" });
    editor.view.dispatch({ selection: { anchor: 5 } });

    // As the site says it again each time anything on it changes.
    editor.setCode(code);

    expect(editor.view.state.doc.toString()).toBe("<p>\none\ntwo\n</p>");
    expect(editor.view.state.selection.main.head).toBe(5);
    expect(typed).toEqual([]);
  });

  it("says it's in the Tab order, so its scrolling box has something to focus", () => {
    const { editor } = open(".a {}");

    expect(editor.view.contentDOM.getAttribute("tabindex")).toBe("0");
  });

  it("fills the height its parent has, and scrolls inside it", () => {
    const { editor } = open(".a {}");

    expect(getComputedStyle(editor.view.dom).height).toBe("100%");
  });

  it("puts the caret at a place, or at the end of shorter code", () => {
    for (const [at, head] of [
      [2, 2],
      [200, 5],
    ] as const) {
      const { editor } = open(".a {}");
      editor.focusAt(at);
      expect(editor.view.state.selection.main.head).toBe(head);
      expect(editor.view.hasFocus).toBe(true);
    }
  });

  it("marks what it's given, which moves with the text until the next", () => {
    const { editor, type, marked } = open("one two");
    editor.setMarks([
      { from: 4, to: 7, severity: "error", message: "Two" },
      // Past the end, as one for a longer text is.
      { from: 40, to: 50, severity: "warning", message: "Gone" },
    ]);
    expect(marked()[0]).toEqual({ text: "two", message: "Two" });

    type("zero ");
    expect(marked()[0]).toEqual({ text: "two", message: "Two" });

    editor.setMarks([]);
    expect(marked()).toEqual([]);
  });

  it("checks the same code again when what its checks read has changed", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    let used: CodeChecks["used"];
    const { editor, marked } = open(".nowhere { color: red; }", {
      checks: () => ({ ...data, used }),
    });
    await vi.advanceTimersByTimeAsync(2000);
    // Not every page is read yet, so nothing is said of a class it hasn't met.
    expect(marked()).toEqual([]);

    used = { classes: new Set(), ids: new Set() };
    await vi.advanceTimersByTimeAsync(2000);
    expect(marked()).toEqual([]);
    editor.checkAgain();
    await vi.advanceTimersByTimeAsync(2000);
    expect(marked().map((each) => each.text)).toEqual([".nowhere"]);
  });

  it.each([
    ["html", '<div class="a"><script src="https://cdn.example.com/a.js"></script></div>'],
    ["css", ".a { background: url(https://cdn.example.com/a.js); }"],
    ["javascript", 'load("https://cdn.example.com/a.js");'],
  ] as const)("reads %s, and marks a file from another website in it", (language, code) => {
    // CodeMirror parses for so long at a time: with the clock stopped, all of it (#1117).
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const { editor } = open(code, { language });

    expect(syntaxTree(editor.view.state).length).toBe(code.length);
    expect(syntaxTree(editor.view.state).toString()).not.toContain("⚠");
    expect(
      marksIn(editor.view.state, language, data).map(({ from, to }) => code.slice(from, to)),
    ).toEqual(["https://cdn.example.com/a.js"]);
  });
});
