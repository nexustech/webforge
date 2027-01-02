import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  bracketMatching,
  ensureSyntaxTree,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
  syntaxTree,
} from "@codemirror/language";
import {
  forEachDiagnostic,
  linter,
  lintGutter,
  lintKeymap,
  setDiagnostics,
  setDiagnosticsEffect,
} from "@codemirror/lint";
import { Annotation, Compartment, EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  tooltips,
  type ViewUpdate,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { CodeLanguage } from "@webforge/model";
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
 * machine (#1096). Only the files from other websites while it isn't, which need no parse; the editor
 * checks again once it is. With `focused`, what's on the line being written can wait
 * ({@link LANGUAGES}' `marksWhenLeft`).
 */
export function marksIn(
  state: EditorState,
  language: CodeLanguage,
  checks: CodeChecks | undefined,
  focused = false,
): readonly CodeMark[] {
  if (checks === undefined) return [];
  const tree = ensureSyntaxTree(state, state.doc.length, LINT_PARSE_MS);
  const code = state.doc.toString();
  const { marks, marksWhenLeft = false } = LANGUAGES[language];
  const own = tree === null ? [] : (marks?.(code, tree, checks) ?? []);
  const at = focused && marksWhenLeft ? (state.field(writing, false) ?? null) : null;
  const line = at === null ? null : state.doc.lineAt(at);
  const waiting = ({ from }: CodeMark) => line !== null && from >= line.from && from <= line.to;
  return [...own.filter((mark) => !waiting(mark)), ...refusedMarks(code, language, checks)].sort(
    (a, b) => a.from - b.from,
  );
}

/**
 * Where the person is writing: a place on the line they last typed on, or none once the caret has
 * left it. Not merely the caret's line, as F8 puts that on a mark.
 */
const writing = StateField.define<number | null>({
  create: () => null,
  update(at, change) {
    const { head } = change.state.selection.main;
    if (change.docChanged && change.annotation(fromDocument) !== true) return head;
    if (at === null) return null;
    const now = change.changes.mapPos(at);
    const { doc } = change.state;
    return doc.lineAt(now).number === doc.lineAt(head).number ? now : null;
  },
});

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
    backgroundColor: "var(--color-code)",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--color-foreground)" },
  "&.cm-focused": { outline: "none" },
  // As `focus-ring-inset`, over the line numbers too, whose background would hide its left side.
  "&.cm-focused::after": {
    content: '""',
    position: "absolute",
    inset: "0",
    zIndex: "201",
    pointerEvents: "none",
    outline: "var(--focus-width) solid var(--color-ring)",
    outlineOffset: "calc(-1 * var(--focus-width))",
  },
  ".cm-gutters": {
    backgroundColor: "var(--color-panel)",
    color: "var(--color-muted-foreground)",
    borderRight: "1px solid var(--color-border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--color-code-line)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--color-accent)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--color-popover)",
    color: "var(--color-popover-foreground)",
    border: "1px solid var(--color-border)",
  },
  // A row no lower than any other control (24 px), and the last cut, as the list scrolls.
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { maxHeight: "180px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { lineHeight: "24px", padding: "0 6px" },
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

/**
 * Where suggestions are drawn for an editor in `parent`. In a dialog, beside the editor and within
 * the part that scrolls: a dialog is moved into place, so what's fixed in it is cut off at its edge.
 */
function suggestionsIn(parent: HTMLElement) {
  const beside = parent.parentElement;
  const fields = parent.closest('[data-slot="form-section"], [data-slot="form-fields"]');
  if (beside === null || fields === null) return [];
  return tooltips({ parent: beside, tooltipSpace: () => fields.getBoundingClientRect() });
}

/** How serious each kind of mark is: a file that stops the export before a rule nothing matches. */
const SERIOUS = { error: 3, warning: 2, info: 1, hint: 0 } as const;

/** Tells `onProblem` the first of the most serious marks, as they change or their lines move. */
const problemListener = (onProblem: (problem: CodeProblem | undefined) => void) =>
  EditorView.updateListener.of(({ state, docChanged, transactions }) => {
    const marked = transactions.some((each) =>
      each.effects.some((effect) => effect.is(setDiagnosticsEffect)),
    );
    if (!marked && !docChanged) return;
    let first:
      | { readonly from: number; readonly message: string; readonly rank: number }
      | undefined;
    forEachDiagnostic(state, ({ message, severity }, from) => {
      const rank = SERIOUS[severity];
      if (first === undefined || rank > first.rank || (rank === first.rank && from < first.from)) {
        first = { from, message, rank };
      }
    });
    onProblem(first && { line: state.doc.lineAt(first.from).number, message: first.message });
  });

/** What the code editor shows, and where it says what was typed. */
export type EditorOptions = {
  /** The code as the site has it. */
  readonly code: string;
  readonly language: CodeLanguage;
  /** The box's attributes: what it's called (`aria-label`), its id, what describes it. */
  readonly attributes: Readonly<Record<string, string>>;
  /**
   * Whether Undo and Redo are the editor's own, letter by letter, as in a form that saves when asked
   * (a dialog's, where the window's are off). Otherwise they're the window's.
   */
  readonly ownUndo?: boolean | undefined;
  /** Called with the whole code after each change the person types. */
  readonly onChange: (code: string) => void;
  /** The site's variables, classes and anchors, for completion. */
  readonly names: () => SiteNames;
  /** What its own checks read. Left out, it marks only what {@link Editor.setMarks} gives it. */
  readonly checks?: (() => CodeChecks | undefined) | undefined;
  /** Called with the first thing marked each time the marks change, or none. */
  readonly onProblem?: ((problem: CodeProblem | undefined) => void) | undefined;
};

/** The first of the most serious things marked in the code: the line it's on, from 1, and why. */
export type CodeProblem = { readonly line: number; readonly message: string };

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
  /** The box's attributes, in place of those before. */
  setAttributes(attributes: Readonly<Record<string, string>>): void;
  /** Runs its own checks again: what they read has changed. */
  checkAgain(): void;
  /**
   * Puts the caret at `pos`, or the end if the code is shorter, scrolled into view, with the focus.
   * With `head`, selects from `pos` to there.
   */
  focusAt(pos: number, head?: number): void;
  destroy(): void;
};

/**
 * The code editor (CT-8, 6.8, #1223): CodeMirror 6 with the site's completion and checks. Unless
 * it's told to keep its own (`ownUndo`), Undo and Redo are the window's (each pause one step), and the
 * editor shows what the site has after them. It fills the height its parent has, and scrolls inside it.
 */
export function createEditor(parent: HTMLElement, options: EditorOptions): Editor {
  const { language, checks, onProblem } = options;
  const attributes = new Compartment();
  const attributesOf = (given: EditorOptions["attributes"]) =>
    // In the Tab order by itself, as editable text; said too, for what reads only the attribute.
    EditorView.contentAttributes.of({ tabindex: "0", ...given });
  /** What the checks read of the editor itself changed: how far it's parsed, or where they type. */
  const checksChanged = (update: ViewUpdate) =>
    syntaxTree(update.startState) !== syntaxTree(update.state) ||
    update.transactions.some((each) => each.effects.some((effect) => effect.is(checkAgain))) ||
    (LANGUAGES[language].marksWhenLeft === true &&
      (update.focusChanged ||
        (update.startState.field(writing) === null) !== (update.state.field(writing) === null)));
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.code,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        writing,
        options.ownUndo === true ? [history(), keymap.of(historyKeymap)] : [],
        suggestionsIn(parent),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        LANGUAGES[language].extension(options.names),
        autocompletion(),
        syntaxHighlighting(highlighting),
        checks === undefined
          ? []
          : linter((current) => marksIn(current.state, language, checks(), current.hasFocus), {
              delay: LINT_DELAY_MS,
              // Checked again as the parse goes on, not only as the code changes.
              needsRefresh: checksChanged,
            }),
        lintGutter(),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...completionKeymap, ...lintKeymap]),
        editorTheme,
        attributes.of(attributesOf(options.attributes)),
        onProblem === undefined ? [] : problemListener(onProblem),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((each) => each.annotation(fromDocument) === true)) return;
          options.onChange(update.state.doc.toString());
        }),
      ],
    }),
  });
  // Esc closes open suggestions and nothing else. Heard on the window, as a dialog hears it on the
  // document, before the editor would.
  const page = parent.ownerDocument.defaultView;
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.target !== view.contentDOM) return;
    if (!closeCompletion(view)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  page?.addEventListener("keydown", onEscape, { capture: true });
  return {
    view,
    setCode(given) {
      // The editor's lines end in \n whatever the code's did: an AI app's can end in \r\n.
      const code = given.replace(/\r\n?/g, "\n");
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
    setAttributes: (given) =>
      view.dispatch({ effects: attributes.reconfigure(attributesOf(given)) }),
    checkAgain: () => view.dispatch({ effects: checkAgain.of(null) }),
    focusAt(pos, head = pos) {
      const inside = (at: number) => Math.min(Math.max(at, 0), view.state.doc.length);
      view.dispatch({
        selection: { anchor: inside(pos), head: inside(head) },
        scrollIntoView: true,
      });
      view.focus();
    },
    destroy() {
      page?.removeEventListener("keydown", onEscape, { capture: true });
      view.destroy();
    },
  };
}
