import { type Field, RichTextMenu } from "@puckeditor/core";
import { Extension, type Extensions } from "@tiptap/core";
import { t } from "@webforge/i18n";
import type { TextMarkRole } from "@webforge/model";
import { LinkIcon, UnlinkIcon } from "lucide-react";
import type { RewriteHow } from "../canvas-engine.js";
import { useEditorState } from "./editor-state.js";
import { RICH_TEXT_EXTENSIONS, RICH_TEXT_OPTIONS } from "./rich-text-options.js";
import { type PickLink, pickLinkInto } from "./text-keys.js";
import { markRoles, type TextMarkName } from "./text-marks.js";
import { type Rewrite, rewriteSelection } from "./text-rewrite.js";
import {
  inLink,
  markRole,
  noLinkHere,
  noTextSelected,
  removeLink,
  setMarkRole,
  type ToolbarState,
} from "./text-tools.js";

/** Puck's rich-text field, with the options and menus it takes. */
type RichtextField = Extract<Field, { type: "richtext" }>;

/** What Puck gives the format toolbar: the editor and its state. */
type ToolbarProps = Parameters<NonNullable<RichtextField["renderInlineMenu"]>>[0];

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
 * The button that takes away the link at the caret. With none there it's off, and its tooltip says
 * so, but it stays in its place: the toolbar is drawn again as the mouse goes down on it (#3079),
 * and a button that moved from under the pointer would get no click.
 */
function RemoveLinkControl({
  editor,
  state,
}: {
  editor: ToolbarProps["editor"];
  state: ToolbarState;
}) {
  const why = noLinkHere(state);
  return (
    <span data-wf-why={why} style={{ display: "contents" }}>
      <RichTextMenu.Control
        icon={<UnlinkIcon size={16} />}
        title={t("canvas.richText.removeLink")}
        // biome-ignore lint/plugin/no-bare-disabled: its reason is on the span; none for the moment before the editor is ready.
        disabled={editor === null || why !== undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (editor !== null) removeLink(editor);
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
  const role = markRole(state, name);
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
        if (editor !== null) setMarkRole(editor, name, next);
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
            <RemoveLinkControl editor={editor} state={state} />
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
    tiptap: {
      extensions: [editorName(label), ...RICH_TEXT_EXTENSIONS, ...extensions],
    },
  };
}
