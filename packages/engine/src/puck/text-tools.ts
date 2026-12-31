import { type Editor, getAttributes, isActive } from "@tiptap/core";
import { type DisabledReasonText, reason } from "@webforge/i18n";
import type { TextMarkRole } from "@webforge/model";
import type { TextMarkName } from "./text-marks.js";

// What the controls of a format toolbar show and do, for both of them: the canvas's (`rich-text.tsx`)
// and the Edit panel's rich text field, through its editor (`text-editor.ts`).

/**
 * What a control of a toolbar shows itself from: the editor's state, which is a new object on
 * every change, and null before there's an editor. Never the editor, which stays the same object
 * while what it holds changes: the React Compiler keeps what was read from it the first time.
 */
export type ToolbarState = Editor["state"] | null;

/** Why a control that works on the selected text is off, while nothing is selected (#2801). */
export function noTextSelected(state: ToolbarState): DisabledReasonText | undefined {
  return state?.selection.empty === true ? reason("canvas.richText.noText") : undefined;
}

/** Whether the selection, or the caret, is in a link. */
export function inLink(state: ToolbarState): boolean {
  return state !== null && isActive(state, "link");
}

/** Why Remove link is off, while neither the selection nor the caret is in a link. */
export function noLinkHere(state: ToolbarState): DisabledReasonText | undefined {
  return state === null || inLink(state) ? undefined : reason("canvas.richText.noLink");
}

/** The role `name`'s mark has at the selection, or an empty string for none. */
export function markRole(state: ToolbarState, name: TextMarkName): TextMarkRole | "" {
  const role = state === null ? undefined : getAttributes(state, name).role;
  return (role ?? "") as TextMarkRole | "";
}

/** Gives the selected text `role`'s colour as `name`'s mark, or takes the mark away with none. */
export function setMarkRole(editor: Editor, name: TextMarkName, role: TextMarkRole | ""): void {
  const chain = editor.chain().focus();
  (role === "" ? chain.unsetMark(name) : chain.setMark(name, { role })).run();
}

/** Takes away the link the selection or the caret is in, the whole of it. */
export function removeLink(editor: Editor): void {
  editor.chain().focus().extendMarkRange("link").unsetLink().run();
}
