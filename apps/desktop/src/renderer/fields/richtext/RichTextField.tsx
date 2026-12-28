import { cn, describedBy, editableBoxClass, type FieldRendererProps } from "@webforge/editor-ui";
import type { TextEditor } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { type RichTextLink, richTextHref, richTextLinkValue, type SiteDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { type FocusEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RichTextFieldChange } from "../../editor/link-change.js";
import { LinkDialog, linkTargets } from "../../links/index.js";
import type { FieldRendererContext } from "../field-context.js";
import { FormatBar } from "./FormatBar.js";

/** The share of the longest text there may be from which the field says how much is used. */
const SAY_FROM = 0.8;

/** Props of {@link RichTextField}, besides the renderer's own. */
type RichTextFieldContext = Pick<FieldRendererContext, "createTextEditor"> & {
  /** The site as it is now, for the link dialog, which reads it as it opens. */
  readonly currentSite: () => SiteDoc;
  readonly library: () => ComponentLibrary;
};

/** The anchor to give a section that has none. */
type Anchor = Exclude<RichTextFieldChange, string>["anchor"];

/** A link asked for, waiting for the dialog: the one at the caret, and the site as it was then. */
type Request = {
  readonly current: RichTextLink | null;
  readonly site: SiteDoc;
  readonly answer: (link: RichTextLink | null | undefined) => void;
};

/**
 * Text with formatting and links, edited in the Edit panel (#2853): a format bar with the canvas
 * toolbar's controls, over a box that grows with its text. It's for text the canvas can't edit, a
 * site's own component's first, and knows nothing of whose it is: it reports a
 * {@link RichTextFieldChange} on every change, at once, and that the person is done as the focus
 * leaves it. Choosing a control or a link isn't leaving.
 */
export function RichTextField({
  id,
  labelId,
  helpId,
  errorId,
  disabled = false,
  disabledReason,
  field,
  value,
  onChange,
  onCommit,
  createTextEditor,
  currentSite,
  library,
}: FieldRendererProps<"richtext"> & RichTextFieldContext) {
  const stored = typeof value === "string" ? value : "";
  const { maxLength } = field;
  const box = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<TextEditor | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  // What the editor calls, as last drawn: it's made once, and what records its changes isn't.
  const latest = useRef({ stored, onChange, currentSite });
  useLayoutEffect(() => {
    latest.current = { stored, onChange, currentSite };
  });
  // The anchor of a section a link was asked to, until the text has the link: one refused for its
  // length gives none.
  const anchoring = useRef<{ readonly href: string; readonly anchor: Anchor } | undefined>(
    undefined,
  );

  useLayoutEffect(() => {
    if (box.current === null) return undefined;
    let waiting: Request | undefined;
    const made = createTextEditor({
      element: box.current,
      text: latest.current.stored,
      maxLength,
      onChange: (text) => {
        const wanted = anchoring.current;
        if (wanted === undefined || !text.includes(wanted.href)) {
          latest.current.onChange(text satisfies RichTextFieldChange);
          return;
        }
        anchoring.current = undefined;
        latest.current.onChange({ text, anchor: wanted.anchor } satisfies RichTextFieldChange);
      },
      pickLink: (current) =>
        new Promise((resolve) => {
          // A new request answers one still open: it leaves its text as it is.
          waiting?.answer(undefined);
          anchoring.current = undefined;
          const asked: Request = {
            current,
            site: latest.current.currentSite(),
            answer: (link) => {
              waiting = undefined;
              setRequest(null);
              resolve(link);
            },
          };
          waiting = asked;
          setRequest(asked);
        }),
    });
    setEditor(made);
    return () => {
      setEditor(null);
      made.destroy();
    };
  }, [createTextEditor, maxLength]);

  // Before the browser takes another key, so a text already typed over is never put back.
  useLayoutEffect(() => editor?.setText(stored), [editor, stored]);

  const state = useSyncExternalStore(
    editor?.subscribe ?? noChanges,
    () => editor?.getState() ?? null,
  );
  const lengthId = `${id}-length`;
  const used = (state?.length ?? 0) / maxLength;
  const said = used >= SAY_FROM || state?.refused === true;
  const description = describedBy(said ? lengthId : undefined, errorId, helpId);
  const invalid = errorId !== undefined;
  useLayoutEffect(
    () =>
      editor?.setBox(
        {
          id,
          role: "textbox",
          "aria-multiline": "true",
          "aria-labelledby": labelId,
          ...(description === undefined ? {} : { "aria-describedby": description }),
          ...(invalid ? { "aria-invalid": "true" } : {}),
          ...(disabled ? { "aria-disabled": "true" } : {}),
          class: BOX,
        },
        !disabled,
      ),
    [editor, id, labelId, description, invalid, disabled],
  );

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (request !== null || event.currentTarget.contains(event.relatedTarget)) return;
    onCommit();
  };

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: hears the focus leave the field, and takes no input itself. */}
      <div className="flex min-w-0 flex-col gap-1" onBlur={onBlur}>
        <FormatBar editor={editor} state={state} labelId={labelId} off={disabledReason} />
        <div ref={box} />
        <p role="status" id={lengthId} className="m-0 text-2xs empty:hidden">
          {state?.refused === true ? (
            <span className="text-destructive-text">{t("editPanel.richText.full")}</span>
          ) : said ? (
            <span className="text-muted-foreground">
              {t("editPanel.richText.used", { percent: Math.floor(used * 100) })}
            </span>
          ) : null}
        </p>
      </div>
      {/* Outside the box above: the focus going round in it isn't the field's to hear. */}
      <LinkDialog
        open={request !== null}
        link={
          request === null || request.current === null
            ? undefined
            : richTextLinkValue(request.current)
        }
        site={request?.site ?? currentSite()}
        targets={request === null ? [] : linkTargets(request.site, library())}
        onSave={({ link, anchor }) => {
          if (request === null) return;
          if (link === undefined) {
            request.answer(null);
            return;
          }
          const href = richTextHref(link);
          anchoring.current = anchor === undefined ? undefined : { href, anchor };
          request.answer({ href, newTab: link.newTab === true });
        }}
        onCancel={() => request?.answer(undefined)}
      />
    </>
  );
}

/** No editor yet, and nothing to hear from it. */
const noChanges = () => () => undefined;

/**
 * The editable box: a text box's look, with what its formatting needs. A highlight and a text colour show that they're there in the editor's own colours, as a theme's may
 * not be readable on the panel; the canvas shows the real ones.
 */
const BOX = cn(
  editableBoxClass,
  "[&_p]:m-0 [&_p+p]:mt-1.5 [&_li_p]:m-0 [&_:is(ul,ol)]:my-1.5 [&_:is(ul,ol)]:pl-5",
  "[&_ul]:list-disc [&_ol]:list-decimal",
  "[&_a]:text-info [&_a]:underline",
  "[&_span[class^=bg-]]:rounded-xs [&_span[class^=bg-]]:bg-ring/25!",
  "[&_span[class^=text-]]:border-b [&_span[class^=text-]]:border-dotted",
  "[&_span[class^=text-]]:border-current [&_span[class^=text-]]:text-inherit!",
);
