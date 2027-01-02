import {
  Button,
  cn,
  describedBy,
  type FieldRendererProps,
  type FieldSpec,
  Textarea,
  useEditorLevel,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { Maximize2Icon } from "lucide-react";
import { type FocusEvent, type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CodeEditor, type CodeProblem } from "../../code-editor/index.js";
import { useLabelFocus } from "../use-label-focus.js";
import { type CodeFactsSource, useCodeFacts } from "./use-code-facts.js";

type CodeFieldProps = FieldRendererProps<"code"> & { readonly source: CodeFactsSource };

/**
 * A code field (#1223): Custom Code's HTML in the Edit panel, and the site's own code in Settings. In
 * Advanced mode, a code editor with the site's names and marks; in Simple mode, where code a site
 * already has still shows, a plain box.
 */
export function CodeField(props: CodeFieldProps) {
  const advanced = useEditorLevel() === "advanced";
  return advanced && props.disabled !== true ? <SiteCode {...props} /> : <PlainBox {...props} />;
}

/** The height of each box, drawn plain or by the editor: in a panel or a form, or in a dialog. */
const HEIGHT = { field: "h-48", large: "h-[min(26rem,50dvh)]" } as const;

const heightOf = ({ large }: FieldSpec<"code">) => (large === true ? HEIGHT.large : HEIGHT.field);

/** The code in a monospace box: not spell-checked or corrected, its lines unwrapped. */
function PlainBox({
  id,
  labelId,
  helpId,
  errorId,
  disabled,
  field,
  value,
  onChange,
  onCommit,
  box,
}: FieldRendererProps<"code"> & {
  /** For the editor that takes its place, which leaves saying that the person is done to the field. */
  readonly box?: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <Textarea
      {...(box === undefined ? { onBlur: onCommit } : { ref: box })}
      id={id}
      aria-labelledby={labelId}
      aria-describedby={describedBy(errorId, helpId)}
      aria-invalid={errorId !== undefined}
      disabled={disabled}
      wrap="off"
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      className={cn("block resize-y py-1.5 font-mono text-xs leading-relaxed", heightOf(field))}
      value={typeof value === "string" ? value : ""}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/**
 * The code editor in a field. It keeps its height whatever is typed, and can be dragged taller. The
 * first thing it marks is written under it, with its line, for someone who doesn't see the mark.
 */
function SiteCode({ source, ...props }: CodeFieldProps) {
  const { id, labelId, helpId, errorId, field, value, onChange, onCommit } = props;
  const standIn = useRef<HTMLTextAreaElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<CodeProblem>();
  const facts = useCodeFacts(source, field);
  useLabelFocus(id, labelId, !ready);
  const problemId = `${id}-problem`;
  const description = describedBy(problem === undefined ? undefined : problemId, errorId, helpId);
  // The editor taking the plain box's place, and its suggestions, aren't leaving the field.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) onCommit();
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: hears the focus leave the box, and takes no input itself. */}
      <div className="relative min-w-0" onBlur={onBlur}>
        {ready ? null : <PlainBox {...props} box={standIn} />}
        <CodeEditor
          code={typeof value === "string" ? value : ""}
          language={field.language}
          attributes={{
            id,
            "aria-labelledby": labelId,
            ...(description === undefined ? {} : { "aria-describedby": description }),
            ...(errorId === undefined ? {} : { "aria-invalid": "true" }),
          }}
          follow={field.follow}
          standIn={standIn}
          // At once, so the two are never on the page together, each with the field's id and name.
          onReady={() => flushSync(() => setReady(true))}
          onChange={onChange}
          names={facts.names}
          checks={facts.checks}
          followChecks={facts.followChecks}
          onProblem={setProblem}
          className={
            ready
              ? cn(
                  "resize-y overflow-hidden rounded-sm border border-control-edge",
                  heightOf(field),
                )
              : // Not hidden: it takes the focus from the plain box, which then goes.
                "h-0 overflow-hidden"
          }
        />
      </div>
      {field.openLarger === undefined ? null : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          aria-haspopup="dialog"
          onClick={field.openLarger}
        >
          <Maximize2Icon aria-hidden="true" />
          {t("codeEditor.larger")}
        </Button>
      )}
      <p role="status" id={problemId} className="m-0 text-xs text-foreground empty:hidden">
        {problem === undefined ? null : t("codeEditor.problem", problem)}
      </p>
    </div>
  );
}
