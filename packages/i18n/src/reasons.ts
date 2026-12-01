import type { ComponentMessageKey } from "./components.js";
import type { MessageKey } from "./translate.js";

/**
 * Every message that says why a control is off, in a menu, the command box or a disabled
 * control's tooltip (UR-11, #1773). Each reads "why: what to do" ("Nothing selected: select an
 * element first."), or, where there's nothing to do, the why alone ({@link REASONS_WITHOUT_ACTION}).
 * A new reason is added here, and `reasons.test.ts` holds it to the form. A site component's field
 * (the colour field's) has its reason in the components' catalogue.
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
] as const satisfies readonly (MessageKey | ComponentMessageKey)[];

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
] as const satisfies readonly (typeof DISABLED_REASON_KEYS)[number][];
