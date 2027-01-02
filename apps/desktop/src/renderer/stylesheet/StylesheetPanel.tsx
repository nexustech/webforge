import { Button } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { CrosshairIcon, PaintbrushIcon } from "lucide-react";
import { type CodeChecks, CodeEditor, type SiteNames } from "../code-editor/index.js";

/** Props of {@link StylesheetPanel}. */
export type StylesheetPanelProps = {
  /** The site's `custom.css`, as the document has it when the panel opens. */
  readonly css: string;
  /**
   * Calls `show` with the stylesheet as it is now, then each time the document changes it (undo,
   * *Target this element*), at once, not on the next render: a render can come after more typing,
   * and would put older text back. Returns how to stop.
   */
  readonly followCss?: ((show: (css: string) => void) => () => void) | undefined;
  /** The person typed: the whole stylesheet as it is now. */
  readonly onChange: (css: string) => void;
  readonly names: () => SiteNames;
  readonly checks: () => CodeChecks;
  /** Calls `changed` when the checks may find something else in the same CSS. Returns how to stop. */
  readonly followChecks?: ((changed: () => void) => () => void) | undefined;
  /** Whether an element is selected, for the two buttons that work on it. */
  readonly hasSelection: boolean;
  /** Whether either of them is being done: both wait for it. */
  readonly writing?: boolean | undefined;
  readonly onTarget: () => void;
  readonly onMoveLook: () => void;
  /**
   * Where the caret should go, with the focus: set after *Target this element*, a new object each
   * time, once the stylesheet it is a position in is shown.
   */
  readonly caret?: { readonly at: number } | undefined;
  /** The caret went there: it's used up, so reopening the panel doesn't put it there again. */
  readonly onCaretShown?: (() => void) | undefined;
};

/**
 * The Stylesheet panel (CT-8, 6.8): the site's `custom.css` in a code editor, with *Target this
 * element* and *Move this look to CSS* for the selected element above it. What's typed shows on
 * the canvas as it's typed.
 */
export function StylesheetPanel({
  css,
  followCss,
  onChange,
  names,
  checks,
  followChecks,
  hasSelection,
  writing = false,
  onTarget,
  onMoveLook,
  caret,
  onCaretShown,
}: StylesheetPanelProps) {
  const why = writing
    ? reason("stylesheet.writing")
    : !hasSelection && reason("stylesheet.target.none");
  return (
    <div className="flex h-full min-h-0 flex-col text-sm">
      <div role="toolbar" aria-label={t("stylesheet.toolbar")} className="flex gap-2 px-3 py-2">
        <Button size="sm" variant="outline" unavailable={why} onClick={onTarget}>
          <CrosshairIcon aria-hidden="true" />
          {t("stylesheet.target")}
        </Button>
        <Button size="sm" variant="outline" unavailable={why} onClick={onMoveLook}>
          <PaintbrushIcon aria-hidden="true" />
          {t("stylesheet.move")}
        </Button>
      </div>
      <CodeEditor
        code={css}
        language="css"
        label={t("stylesheet.editor")}
        follow={followCss}
        onChange={onChange}
        names={names}
        checks={checks}
        followChecks={followChecks}
        caret={caret}
        onCaretShown={onCaretShown}
        className="flex-1 border-t border-border"
      />
    </div>
  );
}
