import { type Field, RichTextMenu } from "@puckeditor/core";
import { type Editor, Extension, type Extensions, getAttributes, isActive } from "@tiptap/core";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import {
  RICH_TEXT_FILE_LINK,
  RICH_TEXT_LIST_LINK,
  RICH_TEXT_PAGE_LINK,
  type TextMarkRole,
} from "@webforge/model";
import { LinkIcon, UnlinkIcon } from "lucide-react";
import type { RewriteHow } from "../canvas-engine.js";
import { useEditorState } from "./editor-state.js";
import { MarkdownPaste } from "./markdown-paste.js";
import { type PickLink, pickLinkInto } from "./text-keys.js";
import { markRoles, type TextMarkName, ThemeColor, ThemeHighlight } from "./text-marks.js";
import { type Rewrite, rewriteSelection } from "./text-rewrite.js";

/** Puck's rich-text field, with the options and menus it takes. */
type RichtextField = Extract<Field, { type: "richtext" }>;

/** What Puck gives the format toolbar: the editor and its state. */
type ToolbarProps = Parameters<NonNullable<RichtextField["renderInlineMenu"]>>[0];

/**
 * Link addresses rich text may hold: the site's own pages and documents (1.28), web pages, email
 * and phone. Others are dropped, pasted ones too.
 */
const ALLOWED_LINK = new RegExp(
  `^(https?:|mailto:|tel:|${RICH_TEXT_PAGE_LINK}|${RICH_TEXT_FILE_LINK}|${RICH_TEXT_LIST_LINK})`,
  "i",
);

/**
 * The formatting rich text allows (F-ED-3, C1, ST-3): bold, italic, underline, links, bullet and
 * numbered lists and alignment, in paragraphs, and a highlight or text colour from the theme's roles
 * (`text-marks.ts`). The editor's schema has nothing else, so text pasted from Word or a web page
 * keeps only that: headings become paragraphs, and fonts, colours of their own, tables, images,
 * strikethrough and the like are dropped. Puck always adds alignment itself.
 */
export const RICH_TEXT_OPTIONS: NonNullable<RichtextField["options"]> = {
  blockquote: false,
  code: false,
  codeBlock: false,
  heading: false,
  horizontalRule: false,
  strike: false,
  // Mod+U (ST-3). Site Check's tip says underlined text can be taken for a link.
  underline: {},
  link: {
    // A click in the editor places the caret; it doesn't follow the link.
    openOnClick: false,
    autolink: false,
    // The address, and `target="_blank"` where the link dialog asks for a new tab; no `rel` (the
    // export adds `noopener`).
    HTMLAttributes: { target: null, rel: null },
    isAllowedUri: (url) => ALLOWED_LINK.test(url),
  },
};

/**
 * What a control of the toolbar shows itself from: the editor's state, which is a new object on
 * every change, and null before there's an editor. Never the editor, which stays the same object
 * while what it holds changes: the React Compiler keeps what was read from it the first time.
 */
type ToolbarState = Editor["state"] | null;

/** Why a control that works on the selected text is off, while nothing is selected (#2801). */
function noTextSelected(state: ToolbarState): DisabledReasonText | undefined {
  return state?.selection.empty === true ? reason("canvas.richText.noText") : undefined;
}

/** Whether the selection, or the caret, is in a link. */
function inLink(state: ToolbarState): boolean {
  return state !== null && isActive(state, "link");
}

/**
 * The link button: asks the app for a link (through `pick`) and sets it on the selected text, or
 * changes the link at the caret. Without text selected or a link to change, there's nothing to link,
 * and its tooltip says so: from an element round it, as Puck's control passes no attributes on. It's
 * there whether the button is off or not (coming and going would remount it), and draws no box.
 */
function LinkControl({
  editor,
  state,
  pick,
}: {
  editor: ToolbarProps["editor"];
  state: ToolbarState;
  pick: PickLink;
}) {
  const isLink = inLink(state);
  const why = isLink ? undefined : noTextSelected(state);
  return (
    <span data-wf-why={why} style={{ display: "contents" }}>
      <RichTextMenu.Control
        icon={<LinkIcon size={16} />}
        title={t("canvas.richText.link")}
        active={isLink}
        // biome-ignore lint/plugin/no-bare-disabled: its reason is on the span; none for the moment before the editor is ready.
        disabled={editor === null || why !== undefined}
        onClick={async (event) => {
          event.stopPropagation();
          if (editor !== null) await pickLinkInto(editor, pick);
        }}
      />
    </span>
  );
}

/**
 * A theme role's colour for the selected text, as `name`'s mark (ST-3): None or one of the roles.
 * A native select, so it reads and works as one from the keyboard and to assistive technology.
 */
function RoleSelect({
  editor,
  state,
  name,
}: {
  editor: ToolbarProps["editor"];
  state: ToolbarState;
  name: TextMarkName;
}) {
  const role = ((state === null ? undefined : getAttributes(state, name).role) ?? "") as
    | TextMarkRole
    | "";
  const label = t(
    name === "themeHighlight" ? "canvas.richText.highlight" : "canvas.richText.color",
  );
  return (
    <select
      aria-label={label}
      data-wf-tip={label}
      value={role}
      // biome-ignore lint/plugin/no-bare-disabled: off only for the moment before the editor is ready.
      disabled={editor === null}
      onMouseDown={(event) => event.stopPropagation()}
      onChange={(event) => {
        const next = event.currentTarget.value as TextMarkRole | "";
        if (editor === null) return;
        const chain = editor.chain().focus();
        (next === "" ? chain.unsetMark(name) : chain.setMark(name, { role: next })).run();
      }}
    >
      <option value="">
        {t(`canvas.richText.${name === "themeHighlight" ? "highlight" : "color"}.none`)}
      </option>
      {markRoles(name).map((each) => (
        <option key={each} value={each}>
          {t(`canvas.richText.role.${each}`)}
        </option>
      ))}
    </select>
  );
}

/** The ways the assistant rewrites text, in the Rewrite menu's order. */
const REWRITE_HOWS: readonly RewriteHow[] = ["friendlier", "shorter", "grammar"];

/**
 * The Rewrite menu (G25a, #873): the assistant rewrites the selected text as chosen, and the app
 * shows the result for review before it replaces the selection. A native select, like the colours,
 * that goes back to its label once chosen. Without text selected there's nothing to rewrite, as its
 * tooltip says.
 */
function RewriteSelect({
  editor,
  state,
  rewrite,
}: {
  editor: ToolbarProps["editor"];
  state: ToolbarState;
  rewrite: Rewrite;
}) {
  const label = t("canvas.richText.rewrite");
  const why = noTextSelected(state);
  return (
    <select
      aria-label={label}
      data-wf-tip={label}
      data-wf-why={why}
      value=""
      // biome-ignore lint/plugin/no-bare-disabled: its reason is beside it; none for the moment before the editor is ready.
      disabled={editor === null || why !== undefined}
      onMouseDown={(event) => event.stopPropagation()}
      onChange={(event) => {
        const how = REWRITE_HOWS.find((each) => each === event.currentTarget.value);
        if (editor !== null && how !== undefined) void rewriteSelection(editor, how, rewrite);
      }}
    >
      <option value="">{label}</option>
      {REWRITE_HOWS.map((how) => (
        <option key={how} value={how}>
          {t(`canvas.richText.rewrite.${how}`)}
        </option>
      ))}
    </select>
  );
}

/**
 * The format toolbar shown over rich text being edited on the canvas (F-ED-3), in the selected
 * element's quick-action bar: bold, italic and underline, a highlight and a text colour from the
 * theme (ST-3), a link and its removal (when the app picks links, `picker()`), the two lists,
 * left, centre and right alignment, and the assistant's Rewrite menu (when the app rewrites text,
 * `rewriter()`, #873).
 */
export function createFormatToolbar(
  picker: () => PickLink | null,
  rewriter: () => Rewrite | null = () => null,
) {
  return function FormatToolbar({ editor }: ToolbarProps) {
    // Drawn again on every change of the content or selection, so the controls follow it.
    const state = useEditorState(editor);
    const pick = picker();
    const rewrite = rewriter();
    return (
      <RichTextMenu>
        <RichTextMenu.Group>
          <RichTextMenu.Bold />
          <RichTextMenu.Italic />
          <RichTextMenu.Underline />
        </RichTextMenu.Group>
        <RichTextMenu.Group>
          <RoleSelect editor={editor} state={state} name="themeHighlight" />
          <RoleSelect editor={editor} state={state} name="themeColor" />
        </RichTextMenu.Group>
        {pick === null ? null : (
          <RichTextMenu.Group>
            <LinkControl editor={editor} state={state} pick={pick} />
            {editor !== null && inLink(state) ? (
              <RichTextMenu.Control
                icon={<UnlinkIcon size={16} />}
                title={t("canvas.richText.removeLink")}
                onClick={(event) => {
                  event.stopPropagation();
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                }}
              />
            ) : null}
          </RichTextMenu.Group>
        )}
        <RichTextMenu.Group>
          <RichTextMenu.BulletList />
          <RichTextMenu.OrderedList />
        </RichTextMenu.Group>
        <RichTextMenu.Group>
          <RichTextMenu.AlignLeft />
          <RichTextMenu.AlignCenter />
          <RichTextMenu.AlignRight />
        </RichTextMenu.Group>
        {rewrite === null ? null : (
          <RichTextMenu.Group>
            <RewriteSelect editor={editor} state={state} rewrite={rewrite} />
          </RichTextMenu.Group>
        )}
      </RichTextMenu>
    );
  };
}

/** The format toolbar without links, for an editor no app picks links for. */
export const FormatToolbar = createFormatToolbar(() => null);

/**
 * Names rich text's editor after its field (#465), as the Edit panel labels it ("Text"): an editor
 * is a text box to assistive technology, which announces it by its name. ProseMirror keeps the
 * attribute, as it changes only the ones it sets itself.
 */
function editorName(label: string) {
  return Extension.create({
    name: "webforgeEditorName",
    onCreate() {
      this.editor.view.dom.setAttribute("aria-label", label);
    },
  });
}

/**
 * Puck's field for rich text, edited on the canvas when `inline`, with `toolbar` over it and
 * `extensions` in its editor (the text keys), named after its field.
 */
export function richTextField(
  label: string,
  inline: boolean,
  toolbar: RichtextField["renderInlineMenu"] = FormatToolbar,
  extensions: Extensions = [],
): RichtextField {
  return {
    type: "richtext",
    label,
    contentEditable: inline,
    options: RICH_TEXT_OPTIONS,
    renderInlineMenu: toolbar,
    // Markdown pasted as the formatting it stands for (6.10b, BS9-4).
    tiptap: {
      extensions: [editorName(label), ThemeHighlight, ThemeColor, MarkdownPaste, ...extensions],
    },
  };
}
