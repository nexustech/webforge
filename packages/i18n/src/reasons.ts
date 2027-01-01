import type { components } from "./en/components/index.js";
import type { en } from "./en.js";
import {
  type MessageKey,
  type ParamsArg,
  type PluralKey,
  type PluralParamsIn,
  plural,
  t,
} from "./translate.js";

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
  "canvas.rename.several",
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
  "style.command.none",
  "edit.copyStyle.inParent",
  "edit.copyStyle.contentMode",
  "edit.copyStyle.none",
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
  "add.reason.noSection",
  "add.reason.noHolder",
  "export.running",
  "siteCheck.pageSize.checking",
  "siteCheck.pageSize.exporting",
  "siteCheck.pageSize.publishing",
  "notes.resolve.none",
  "stylesheet.target.none",
  "stylesheet.writing",
  "findReplace.replaceAll.empty",
  "findReplace.replaceAll.none",
  "help.report.writeFirst",
  "help.report.clearNothing",
  "help.report.copy.reading",
  "diagnostics.clear.nothing",
  "diagnostics.reading",
  "diagnostics.save.nothing",
  "aiApps.add.off",
  "aiApps.add.adding",
  "aiApps.added.installing",
  "assistant.newConversation.empty",
  "assistant.settings.setLimit.invalid",
  "assistant.settings.turnOn.noProvider",
  "assistant.rewrite.use.empty",
  "assistant.provider.saveKey.empty",
  "assistant.provider.save.noAddress",
  "assistant.provider.save.badAddress",
  "assistant.signIn.finish.empty",
  "publish.netlify.connect.noToken",
  "publish.destinations.failed.full",
  "publish.destinations.add.reading",
  "colour.addConfirm.noName",
  "newSite.create.noName",
  "newSite.making.wait",
  "newSite.making.save",
  "newSite.making.unsaved",
  "form.held.noName",
  "form.held.nameTaken",
  "form.held.tooLong.one",
  "form.held.tooLong.other",
  "canvasToolbar.addDevice.held.size",
  "canvasToolbar.width.held",
  "link.held.page",
  "link.held.email",
  "link.held.phone",
  "link.held.url",
  "link.held.file",
  "link.held.label",
  "link.held.section",
  "link.held.other",
  "theme.components.none",
  "versionHistory.savingFirst.reason",
  "ui.picker.choose.none",
  "assistant.replying.reason",
  "assistant.answering.reason",
  "assistant.send.empty",
  "assistant.held.applying.reason",
  "componentImport.adding.add.reason",
  "componentImport.adding.replace.reason",
  "componentReview.drawing.reason",
  "componentReview.notDrawn.reason",
  "componentReview.notDrawn.again.reason",
  "componentReview.checking.reason",
  "componentReview.unknown.reason",
  "componentReview.keep.reason",
  "componentReview.discard.reason",
  "assistant.provider.saveKey.saving.reason",
  "assistant.signIn.finishing.reason",
  "ai.away.undoing",
  "editPanel.list.first",
  "editPanel.list.last",
  "editPanel.list.full",
  "columnsToolbar.removeColumn.fewest",
  "columnsToolbar.addColumn.most",
  "footerToolbar.removeColumn.none",
  "footerToolbar.addColumn.most",
  "fonts.choose.downloading",
  "editPanel.classes.browse.reading",
  "colour.addConfirm.adding",
  "publish.destinations.testing.reason",
  "publish.run.signInFirst",
  "publish.run.passwordChanged",
  "publish.run.noNetlifySite",
  "publish.netlify.signingIn",
  "publish.netlify.newSite.reading",
  "publish.netlify.newSite.unread",
  "publish.netlify.newSite.signInAgain",
  "command.zoomIn.most",
  "command.zoomOut.most",
  "canvasToolbar.rotate.noDevice",
  "theme.studio.own.add.full",
  "style.applying",
  "versionHistory.busy",
  "field.listStyle.unavailable",
  "field.highlightStyle.unavailable",
  "field.onePlanWide.unavailable",
  "field.planBadge.unavailable",
  "field.titlePlace.unavailable",
  "field.planIcon.unavailable",
  "field.imageShape.unavailable",
  "field.hoverTiming.unavailable",
  "site.settings.readableByAi.off",
  "pageSettings.homeFile",
  "pageSettings.notFoundFile",
  "shell.disabled.several",
  "shell.disabled.noSite",
  "shell.disabled.noPanels",
  "command.savePage.saving",
  "command.interfaceZoomIn.most",
  "command.interfaceZoomOut.most",
  "site.code.open.advanced",
  "site.close.closing",
  "site.keptCopy.saving",
  "site.zip.saving",
  "command.noRecent.reason",
  "command.clearRecent.pinnedOnly",
  "editPanel.resetField.same",
  "editPanel.resetToLook.same",
  "help.forElement.none",
  "shell.disabled.notOnPage",
  "site.media.adding.busy",
  "quickStart.homePage.stays",
  "layers.arrow.filtering",
  "canvas.richText.noText",
  "canvas.richText.noLink",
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
  "help.report.clearNothing",
  "editPanel.list.first",
  "editPanel.list.last",
  "columnsToolbar.removeColumn.fewest",
  "columnsToolbar.addColumn.most",
  "footerToolbar.removeColumn.none",
  "footerToolbar.addColumn.most",
  "command.zoomIn.most",
  "command.zoomOut.most",
  "pageSettings.homeFile",
  "pageSettings.notFoundFile",
  "shell.disabled.noPanels",
  "command.interfaceZoomIn.most",
  "command.interfaceZoomOut.most",
  "command.noRecent.reason",
  "help.forElement.none",
  "editPanel.resetField.same",
  "editPanel.resetToLook.same",
  "quickStart.homePage.stays",
] as const satisfies readonly (typeof DISABLED_REASON_KEYS)[number][];

/**
 * Every notice that says why something people tried didn't happen: a paste, a move, a copy, an
 * export (#1797). Each reads as a disabled control's reason does, "why: what to do" ("Nothing
 * copied yet: copy a section or element first."), or the why alone where there's nothing to do
 * ({@link REFUSALS_WITHOUT_ACTION}), and `reasons.test.ts` holds it to the form. Shown in a notice,
 * not on a control, so they're made with {@link refusal} (#2033), not {@link reason}. A new refusal
 * is added here.
 */
export const REFUSAL_KEYS = [
  "site.clipboard.nothing",
  "site.clipboard.onlySharedLinked",
  "site.clipboard.cantPaste",
  "site.clipboard.cantShow",
  "site.clipboard.cantCut",
  "site.clipboard.sharedRegion",
  "site.clipboard.readOnly",
  "site.clipboard.advancedLeftOut.one",
  "site.clipboard.advancedLeftOut.other",
  "site.media.failed.readOnly",
  "bulk.shared",
  "bulk.first",
  "bulk.last",
  "bulk.full",
  "bulk.overfull",
  "canvas.splitText.notHere",
  "canvas.splitText.locked",
  "layers.copyRegion",
  "layers.copyDesign",
  "layers.dropNotAllowed",
  "stylesheet.move.nothing",
  "stylesheet.move.inside",
  "stylesheet.move.keptColours",
  "theme.own.full",
  "theme.own.renameFull",
  "versionHistory.readOnly",
  "versionHistory.readOnly.change",
  "site.keptCopy.saveOverOpenSite",
  "site.zip.ownFile",
  "siteCheck.exportBlocked.one",
  "siteCheck.exportBlocked.other",
  "siteCheck.publishBlocked.one",
  "siteCheck.publishBlocked.other",
  "publish.republish.mustFix.one",
  "publish.republish.mustFix.other",
  "aiApps.add.failed.off",
  "assistant.error.consent-needed",
  "assistant.error.not-signed-in",
  "assistant.error.no-model",
  "assistant.error.limit-reached",
  "assistant.error.busy",
  "assistant.error.no-site",
  "assistant.link.refused",
  "assistant.tool.refused",
  "assistant.review.refused.one",
  "assistant.review.refused.other",
  "fonts.download.notAllowed",
  "look.same.page",
  "look.same.site",
] as const satisfies readonly MessageKey[];

/** The refusals with nothing to do about them: the why alone, in one sentence. */
export const REFUSALS_WITHOUT_ACTION = [
  "site.clipboard.advancedLeftOut.one",
  "site.clipboard.advancedLeftOut.other",
  "bulk.first",
  "bulk.last",
  "canvas.splitText.notHere",
  "layers.copyRegion",
  "layers.copyDesign",
  "layers.dropNotAllowed",
  "stylesheet.move.nothing",
  "stylesheet.move.inside",
  "stylesheet.move.keptColours",
  "look.same.page",
  "look.same.site",
] as const satisfies readonly (typeof REFUSAL_KEYS)[number][];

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

/** A plural whose every form is one of `Listed`: a reason's, or a refusal's. */
type PluralListedKey<Listed extends string> = {
  [B in PluralKey]: `${B}.one` | `${B}.other` extends Listed ? B : never;
}[PluralKey];

/** A plural whose every form is a listed reason: what {@link pluralReason} takes. */
export type PluralReasonKey = PluralListedKey<DisabledReasonKey>;

/**
 * {@link reason} for a count (B10, #1754): `base.one` or `base.other`, as {@link plural} picks
 * them, both of them listed reasons.
 *
 * @example pluralReason("form.held.tooLong", 40, { label: "Name" })
 */
export function pluralReason<B extends PluralReasonKey>(
  base: B,
  count: number,
  ...params: PluralParamsIn<typeof en, B>
): DisabledReasonText {
  return asDisabledReason(plural(base, count, ...params));
}

/** A key of {@link REFUSAL_KEYS}: what {@link refusal} takes. */
export type RefusalKey = (typeof REFUSAL_KEYS)[number];

declare const refusalBrand: unique symbol;

/**
 * Why something someone tried didn't happen, as a notice says it (UR-11, #2033). Only
 * {@link refusal} makes one, from a listed key, so what carries nothing but refusals (a bulk
 * action's `refused`, Site Check's gate) takes this, and a refusal worded outside the list, which
 * `reasons.test.ts` holds to the form, doesn't compile there. A notice (`notify`, a toast) carries
 * other words too, so it takes a `string`, which this is.
 */
export type RefusalText = string & { readonly [refusalBrand]: "RefusalText" };

/** The text of a listed refusal as a {@link RefusalText}: the one place that says it is one. */
function asRefusal(text: string): RefusalText {
  return text as RefusalText;
}

/**
 * Why something tried didn't happen (UR-11, #2033): the message for `key`, one of
 * {@link REFUSAL_KEYS}, with its `{placeholder}`s filled in as {@link t} fills them.
 *
 * @example refusal("site.clipboard.nothing") // "Nothing copied yet: copy a section or element first."
 */
export function refusal<K extends RefusalKey>(key: K, ...params: ParamsArg<K>): RefusalText {
  return asRefusal(t(key, ...params));
}

/** A plural whose every form is a listed refusal: what {@link pluralRefusal} takes. */
export type PluralRefusalKey = PluralListedKey<RefusalKey>;

/**
 * {@link refusal} for a count: `base.one` or `base.other`, as {@link plural} picks them, both of
 * them listed refusals.
 *
 * @example pluralRefusal("siteCheck.exportBlocked", 2)
 */
export function pluralRefusal<B extends PluralRefusalKey>(
  base: B,
  count: number,
  ...params: PluralParamsIn<typeof en, B>
): RefusalText {
  return asRefusal(plural(base, count, ...params));
}
