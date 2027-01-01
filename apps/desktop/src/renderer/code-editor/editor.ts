import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap } from "@codemirror/commands";
import {
  bracketMatching,
  ensureSyntaxTree,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
  syntaxTree,
} from "@codemirror/language";
import { linter, lintGutter, lintKeymap, setDiagnostics } from "@codemirror/lint";
import { Annotation, EditorState, StateEffect } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { CodeLanguage } from "@webforge/site-check";
import { LANGUAGES } from "./languages.js";
import { type CodeChecks, type CodeMark, refusedMarks } from "./marks.js";
import type { SiteNames } from "./site-names.js";

/** How long after the last keystroke the code is checked again. */
const LINT_DELAY_MS = 500;

/** How long a check may parse the rest of the code first. */
const LINT_PARSE_MS = 100;

/**
 * What's wrong in `state`'s code, in order, once all of it is parsed: CodeMirror parses a while at a
 * time, and the part not yet parsed would read as invalid, a mark nothing took away again on a busy
 * machine (#1096). Nothing while it isn't; the editor checks again once it is.
 */
export function marksIn(
  state: EditorState,
  language: CodeLanguage,
  checks: CodeChecks | undefined,
): readonly CodeMark[] {
  if (checks === undefined) return [];
  const tree = ensureSyntaxTree(state, state.doc.length, LINT_PARSE_MS);
  if (tree === null) return [];
  const code = state.doc.toString();
  return [
    ...(LANGUAGES[language].marks?.(code, tree, checks) ?? []),
    ...refusedMarks(code, language, checks),
  ].sort((a, b) => a.from - b.from);
}

/** Asks for the code to be checked again, though it hasn't changed: what the checks read has. */
const checkAgain = StateEffect.define();

/** Marks a change the document made (undo, another window's edit), not the person's typing. */
const fromDocument = Annotation.define<boolean>();

/**
 * The editor's colours (CT-8): the window's own tokens, so it follows the light and dark themes,
 * and the canvas's code font. Its text size is its parent's.
 */
const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--color-foreground)",
    backgroundColor: "var(--color-background)",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--color-foreground)" },
  "&.cm-focused": { outline: "2px solid var(--color-ring)", outlineOffset: "-2px" },
  ".cm-gutters": {
    backgroundColor: "var(--color-panel)",
    color: "var(--color-muted-foreground)",
    borderRight: "1px solid var(--color-border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--color-hover)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--color-accent)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--color-popover)",
    color: "var(--color-popover-foreground)",
    border: "1px solid var(--color-border)",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "var(--color-accent)",
    color: "var(--color-accent-foreground)",
  },
});

/** The code's parts in the window's text colours, each readable on its background in both themes. */
const highlighting = HighlightStyle.define([
  { tag: tags.comment, color: "var(--color-muted-foreground)", fontStyle: "italic" },
  // Selectors stand out by weight: the main colour is too light to read as text on the panel.
  { tag: [tags.className, tags.labelName, tags.tagName], fontWeight: "600" },
  { tag: [tags.propertyName, tags.variableName], color: "var(--color-foreground)" },
  { tag: [tags.string, tags.url], color: "var(--color-success)" },
  { tag: [tags.number, tags.unit, tags.color], color: "var(--color-destructive-text)" },
  { tag: [tags.keyword, tags.modifier, tags.atom], color: "var(--color-info)" },
]);

/** What the editor reads of the site as it goes. */
export type CodeSite = {
  /** The site's variables, classes and anchors, for completion. */
  readonly names: () => SiteNames;
  /** What the checks read besides the code. */
  readonly checks: () => CodeChecks;
};

/** What the code editor shows, and where it says what was typed. */
export type EditorOptions = {
  /** The code as the site has it. */
  readonly code: string;
  readonly language: CodeLanguage;
  /** What the editor is called, for a screen reader. */
  readonly label: string;
  /** Called with the whole code after each change the person types. */
  readonly onChange: (code: string) => void;
  readonly names: CodeSite["names"];
  /** What its own checks read. Left out, it marks only what {@link Editor.setMarks} gives it. */
  readonly checks?: (() => CodeChecks | undefined) | undefined;
};

/** The code editor in the page, and how to update it and take it away. */
export type Editor = {
  readonly view: EditorView;
  /** Shows `code` if it differs: the site changed it (undo, *Target this element*). */
  setCode(code: string): void;
  /**
   * Marks `marks`, in place of those before, for an editor without checks of its own: they move with
   * the text until the next.
   */
  setMarks(marks: readonly CodeMark[]): void;
  /** Runs its own checks again: what they read has changed. */
  checkAgain(): void;
  /** Puts the caret at `pos`, or the end if the code is shorter, scrolled into view, with the focus. */
  focusAt(pos: number): void;
  destroy(): void;
};

/**
 * The code editor (CT-8, 6.8, #1223): CodeMirror 6 with the site's completion and checks. It has no
 * history of its own: Undo and Redo are the window's (each pause one step), and the editor shows
 * what the site has after them. It fills the height its parent has, and scrolls inside it.
 */
export function createEditor(parent: HTMLElement, options: EditorOptions): Editor {
  const { language, checks } = options;
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.code,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        LANGUAGES[language].extension(options.names),
        autocompletion(),
        syntaxHighlighting(highlighting),
        checks === undefined
          ? []
          : linter((current) => marksIn(current.state, language, checks()), {
              delay: LINT_DELAY_MS,
              // Checked again as the parse goes on, not only as the code changes.
              needsRefresh: (update) =>
                syntaxTree(update.startState) !== syntaxTree(update.state) ||
                update.transactions.some((each) =>
                  each.effects.some((effect) => effect.is(checkAgain)),
                ),
            }),
        lintGutter(),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...completionKeymap, ...lintKeymap]),
        editorTheme,
        EditorView.contentAttributes.of({ "aria-label": options.label }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((each) => each.annotation(fromDocument) === true)) return;
          options.onChange(update.state.doc.toString());
        }),
      ],
    }),
  });
  return {
    view,
    setCode(code) {
      const current = view.state.doc.toString();
      if (current === code) return;
      // Only the part that differs is replaced, so the caret stays where it was around it.
      let start = 0;
      while (start < current.length && start < code.length && current[start] === code[start]) {
        start += 1;
      }
      let end = 0;
      while (
        end < current.length - start &&
        end < code.length - start &&
        current[current.length - 1 - end] === code[code.length - 1 - end]
      ) {
        end += 1;
      }
      view.dispatch({
        changes: {
          from: start,
          to: current.length - end,
          insert: code.slice(start, code.length - end),
        },
        annotations: fromDocument.of(true),
      });
    },
    setMarks(marks) {
      const end = view.state.doc.length;
      const shown = marks.map((mark) => {
        const from = Math.min(mark.from, end);
        return { ...mark, from, to: Math.min(Math.max(mark.to, from), end) };
      });
      view.dispatch(setDiagnostics(view.state, shown));
    },
    checkAgain: () => view.dispatch({ effects: checkAgain.of(null) }),
    focusAt(pos) {
      const anchor = Math.min(Math.max(pos, 0), view.state.doc.length);
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
      view.focus();
    },
    destroy: () => view.destroy(),
  };
}
