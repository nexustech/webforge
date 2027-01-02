import { cn } from "@webforge/editor-ui";
import type { CodeLanguage } from "@webforge/site-check";
import { useEffect, useEffectEvent, useRef } from "react";
import type { Editor } from "./editor.js";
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
  /** What it's called, for a screen reader. */
  readonly label: string;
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
 * A code editor for the site's own code (CT-8, #1223): the Stylesheet's. It fills the height it's
 * given and scrolls inside it.
 */
export function CodeEditor({
  code,
  language,
  label,
  follow,
  onChange,
  names,
  checks,
  followChecks,
  marks,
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
  const first = useEffectEvent(() => ({ code, label, checked: checks !== undefined }));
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
    void loadEditor().then(({ createEditor }) => {
      if (gone) return;
      const { checked, ...shown } = first();
      const made = createEditor(parent, {
        ...shown,
        language,
        onChange: changed,
        names: readNames,
        checks: checked ? readChecks : undefined,
      });
      editor.current = made;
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
    });
    return () => {
      gone = true;
      stop?.();
      editor.current = null;
    };
  }, [language]);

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
