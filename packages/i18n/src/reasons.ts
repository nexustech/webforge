import type { components } from "./en/components/index.js";
import { type MessageKey, type ParamsArg, t } from "./translate.js";

/**
 * Every message that says why a control is off, in a menu, the command box or a disabled
 * control's tooltip (UR-11, #1773). Each reads "why: what to do" ("Nothing selected: select an
 * element first."), or, where there's nothing to do, the why alone ({@link REASONS_WITHOUT_ACTION}).
 * A new reason is added here, and `reasons.test.ts` holds it to the form. A site component's field
 * (the colour field's) has its reason in the components' catalogue. Only {@link reason} (or the
 * components' `componentReason`) makes the text a disabled control takes, so every reason shown is
 * one of these (#1796).
 */
export const DISABLED_REASON_KEYS = [
  "shell.disabled.noSelection",
  "shell.disabled.layoutLocked",
  "editor.undo.none",
  "editor.redo.none",
  "edit.pasteStyle.nothingCopied",
  "edit.pasteStyle.selectKind",
  "command.openRecent.isOpen",
  "canvasToolbar.addDevice.full",
  "listToolbar.noItem",
  "canvas.rename.many",
  "canvas.rename.inLayers",
  "canvas.rename.inDesign",
  "canvas.rename.inCopy",
  "canvas.hide.inLayers",
  "canvas.hide.inDesign",
  "canvas.hide.inCopy",
  "canvas.selectSimilar.inShared",
  "canvas.selectSimilar.inDesign",
  "canvas.selectSimilar.inCopy",
  "style.command.inShared",
  "style.command.inSharedPart",
  "style.command.inParent",
  "edit.copyStyle.inParent",
  "edit.copyStyle.contentMode",
  "canvas.sharedSection.selectOne",
  "canvas.saveSharedSection.select",
  "canvas.saveSharedSection.none",
  "canvas.saveSharedSection.isCopy",
  "canvas.saveSharedSection.inRegion",
  "canvas.sharedSection.selectCopy",
  "editPanel.group.paste.nothing",
  "editPanel.group.paste.notHere",
  "editPanel.group.reset.nothing",
  "editPanel.group.locked",
  "layers.shown.editorHidden.region",
  "add.notHere",
  "export.running",
  "notes.resolve.none",
  "stylesheet.target.none",
  "findReplace.replaceAll.empty",
  "findReplace.replaceAll.none",
  "help.report.writeFirst",
  "diagnostics.clear.nothing",
  "aiApps.add.off",
  "assistant.newConversation.empty",
  "assistant.settings.setLimit.invalid",
  "assistant.rewrite.use.empty",
  "assistant.provider.saveKey.empty",
  "assistant.provider.save.noAddress",
  "assistant.provider.save.badAddress",
  "assistant.signIn.finish.empty",
  "publish.netlify.connect.noToken",
  "publish.destinations.failed.full",
  "colour.addConfirm.noName",
  "newSite.create.noName",
  "theme.components.none",
  "versionHistory.savingFirst.reason",
] as const satisfies readonly (MessageKey | keyof typeof components)[];

/**
 * The reasons with nothing to do but wait or leave it (UR-11): the why alone, kept short. Where
 * there's something to wait for or do, the reason says it ("An export is already running: wait for
 * it to finish.").
 */
export const REASONS_WITHOUT_ACTION = [
  "editor.undo.none",
  "editor.redo.none",
  "command.openRecent.isOpen",
  "editPanel.group.reset.nothing",
  "diagnostics.clear.nothing",
  "assistant.newConversation.empty",
  "theme.components.none",
  "versionHistory.savingFirst.reason",
] as const satisfies readonly (typeof DISABLED_REASON_KEYS)[number][];

/** A key of {@link DISABLED_REASON_KEYS} in the app's own catalogue: what {@link reason} takes. */
export type DisabledReasonKey = Extract<(typeof DISABLED_REASON_KEYS)[number], MessageKey>;

/** A key of {@link DISABLED_REASON_KEYS} in the site components' catalogue (the colour field's). */
export type ComponentDisabledReasonKey = Exclude<(typeof DISABLED_REASON_KEYS)[number], MessageKey>;

declare const reasonBrand: unique symbol;

/**
 * Why a control is off, as a menu, the command box or a disabled control shows it (UR-11, #1796).
 * Only {@link reason} makes one, from a listed key, so a reason worded outside the list, which
 * `reasons.test.ts` holds to the form, doesn't compile: every place that shows a reason takes this,
 * never a `string`. It is a string still, for everything that reads one. Branded here rather than
 * with `@webforge/model`'s `Brand`, which this package sits below and which needs zod.
 */
export type DisabledReasonText = string & { readonly [reasonBrand]: "DisabledReasonText" };

/** The text of a listed reason as a {@link DisabledReasonText}: the one place that says it is one. */
export function asDisabledReason(text: string): DisabledReasonText {
  return text as DisabledReasonText;
}

/**
 * Why a control is off (UR-11): the message for `key`, one of {@link DISABLED_REASON_KEYS}, with
 * its `{placeholder}`s filled in as {@link t} fills them.
 *
 * @example reason("shell.disabled.noSelection") // "Nothing selected: select an element first."
 */
export function reason<K extends DisabledReasonKey>(
  key: K,
  ...params: ParamsArg<K>
): DisabledReasonText {
  return asDisabledReason(t(key, ...params));
}
