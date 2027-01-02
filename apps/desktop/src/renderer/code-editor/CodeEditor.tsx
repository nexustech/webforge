import { cn } from "@webforge/editor-ui";
import type { CodeLanguage } from "@webforge/site-check";
import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { reportFailure } from "../log.js";
import type { CodeProblem, Editor } from "./editor.js";
import type { CodeChecks, CodeMark } from "./marks.js";
import type { SiteNames } from "./site-names.js";

/** CodeMirror and the editor made with it, in a file of their own that loads when first drawn. */
const loadEditor = () => import("./editor.js");

/** Props of {@link CodeEditor}. */
export type CodeEditorProps = {
  /** The code, as the site has it when the editor is first drawn. */
  readonly code: string;
  /** What it's written in, as long as it's drawn. */
  readonly language: CodeLanguage;
  /** What it's called, for a screen reader, where no label on the page names it. */
  readonly label?: string | undefined;
  /** Its box's other attributes: its id, the label that names it and what describes it. */
  readonly attributes?: Readonly<Record<string, string>> | undefined;
  /**
   * Whether Undo and Redo are its own, for code saved only when asked, as in a dialog. Otherwise
   * they're the window's.
   */
  readonly ownUndo?: boolean | undefined;
  /**
   * A plain box with the same code, drawn by the caller until {@link CodeEditorProps.onReady}: the
   * person can type while the editor loads, or if it can't. The editor takes over what was typed,
   * the focus and the selection, once a word being composed (an Input Method Editor's) is finished.
   */
  readonly standIn?: RefObject<HTMLTextAreaElement | null> | undefined;
  /** The editor is drawn. */
  readonly onReady?: (() => void) | undefined;
  /**
   * Calls `show` with the code as it is now, then each time the site changes it (undo, *Target this
   * element*), at once, not on the next render: a render can come after more typing, and would put
   * older text back. Returns how to stop.
   */
  readonly follow?: ((show: (code: string) => void) => () => void) | undefined;
  /** The person typed: the whole code as it is now. */
  readonly onChange: (code: string) => void;
  /** The site's variables, classes and anchors, for completion. */
  readonly names: () => SiteNames;
  /** What the editor's own checks read; left out, it marks only {@link CodeEditorProps.marks}. */
  readonly checks?: (() => CodeChecks) | undefined;
  /** Calls `changed` when the checks may find something else in the same code. Returns how to stop. */
  readonly followChecks?: ((changed: () => void) => () => void) | undefined;
  /** What to mark in the code, found outside the editor: for one without checks of its own. */
  readonly marks?: readonly CodeMark[] | undefined;
  /** Called with the first thing marked each time the marks change, or none. */
  readonly onProblem?: ((problem: CodeProblem | undefined) => void) | undefined;
  /**
   * Where the caret should go, with the focus: a new object each time, once the code it is a position
   * in is shown.
   */
  readonly caret?: { readonly at: number } | undefined;
  /** The caret went there: it's used up, so drawing the editor again doesn't put it there again. */
  readonly onCaretShown?: (() => void) | undefined;
  readonly className?: string | undefined;
};

/**
 * A code editor for the site's own code (CT-8, #1223): the Stylesheet's, and the code fields'. It fills the height it's
 * given and scrolls inside it.
 */
export function CodeEditor({
  code,
  language,
  label,
  attributes,
  ownUndo = false,
  standIn,
  onReady,
  follow,
  onChange,
  names,
  checks,
  followChecks,
  marks,
  onProblem,
  caret,
  onCaretShown,
  className,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  // The editor is made once; what it calls are effect events, so it always has the latest.
  const changed = useEffectEvent((next: string) => onChange(next));
  const readNames = useEffectEvent(() => names());
  const readChecks = useEffectEvent(() => checks?.());
  const named = { ...(label === undefined ? {} : { "aria-label": label }), ...attributes };
  const first = useEffectEvent(() => ({
    code,
    attributes: named,
    ownUndo,
    checked: checks !== undefined,
    tells: onProblem !== undefined,
  }));
  const problem = useEffectEvent((found: CodeProblem | undefined) => onProblem?.(found));
  const ready = useEffectEvent(() => onReady?.());
  const followCode = useEffectEvent((show: (next: string) => void) => follow?.(show));
  const followChecked = useEffectEvent((again: () => void) => followChecks?.(again));
  const given = useEffectEvent(() => ({ caret, marks }));
  const caretShown = useEffectEvent(() => onCaretShown?.());

  useEffect(() => {
    const parent = host.current;
    if (parent === null) return;
    // CodeMirror loads with the editor, the first time one is drawn: never when the window opens.
    let gone = false;
    let stop: (() => void) | undefined;
    const typed = standIn === undefined ? undefined : watchComposing(standIn.current);
    const make = async () => {
      const { createEditor } = await loadEditor();
      await typed?.composed();
      if (gone) return;
      const { checked, tells, ...shown } = first();
      // What the person did in the plain box meanwhile: its text, its selection and the focus.
      const box = standIn?.current ?? null;
      const made = createEditor(parent, {
        ...shown,
        ...(box === null ? {} : { code: box.value }),
        language,
        onChange: changed,
        names: readNames,
        checks: checked ? readChecks : undefined,
        onProblem: tells ? problem : undefined,
      });
      editor.current = made;
      if (box !== null && box.ownerDocument.activeElement === box) {
        made.focusAt(box.selectionStart, box.selectionEnd);
      }
      const stopCode = followCode((next) => made.setCode(next));
      const stopChecks = followChecked(() => made.checkAgain());
      stop = () => {
        stopCode?.();
        stopChecks?.();
        made.destroy();
      };
      // What was asked for while CodeMirror loaded (*Target this element* opening the panel).
      const pending = given();
      if (pending.marks !== undefined) made.setMarks(pending.marks);
      if (pending.caret !== undefined) {
        made.focusAt(pending.caret.at);
        caretShown();
      }
      ready();
    };
    // silent: the plain box, where there is one, keeps working, and the log says what went wrong.
    make().catch((error: unknown) => reportFailure("codeEditor.load", error));
    return () => {
      gone = true;
      typed?.stop();
      stop?.();
      editor.current = null;
    };
  }, [language, standIn]);

  // By what they are, not by the object given, which is new at each drawing.
  const namedBy = JSON.stringify(named);
  useEffect(() => {
    editor.current?.setAttributes(JSON.parse(namedBy));
  }, [namedBy]);

  useEffect(() => {
    if (marks !== undefined) editor.current?.setMarks(marks);
  }, [marks]);

  useEffect(() => {
    const shown = editor.current;
    if (caret === undefined || shown === null) return;
    shown.focusAt(caret.at);
    caretShown();
  }, [caret]);

  // The editor's text size is set here, where the window's stylesheet sets it from the first frame,
  // not in CodeMirror's theme: that applied a moment after the editor first measured its lines, and
  // the gutter kept the larger lines' spacing (#1096). The working text size, 13 px (#1015).
  return <div ref={host} className={cn("min-h-0 text-xs", className)} />;
}

/** Hears whether a word is being composed in `box`, and says when none is. */
function watchComposing(box: HTMLTextAreaElement | null) {
  let composing = false;
  let waiting: (() => void) | undefined;
  const start = () => {
    composing = true;
  };
  const end = () => {
    composing = false;
    // Once the box has told of the word it ends with.
    setTimeout(() => waiting?.());
  };
  box?.addEventListener("compositionstart", start);
  box?.addEventListener("compositionend", end);
  return {
    composed: async () => {
      while (composing) await new Promise<void>((resolve) => (waiting = resolve));
    },
    stop: () => {
      composing = false;
      waiting?.();
      box?.removeEventListener("compositionstart", start);
      box?.removeEventListener("compositionend", end);
    },
  };
}
