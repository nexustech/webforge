/**
 * Every command's id (#2002): the area that implements a command registers it under its id here,
 * and the title bar, the menus, the shortcuts and main find it by the same constant, so a rename
 * can't silently disconnect anything: a misspelt id doesn't compile ({@link CommandId}). Ids made
 * from something else are a family's ({@link COMMAND_FAMILIES}).
 */
export const COMMAND_IDS = {
  newSite: "site.new",
  quickStart: "site.quickStart",
  openSite: "site.open",
  // File › Open Recent (3.18): its sites are `site.openRecent.<id>`, then Clear Recent.
  openRecent: "site.openRecent",
  clearRecent: "site.clearRecent",
  noRecent: "site.noRecent",
  // A site's ZIP (4.7): a copy of the open site saved as one, and a site opened from one.
  saveSiteZip: "site.saveZip",
  openSiteZip: "site.openZip",
  // The copy kept from before an update (#1525): offered only while the open site has one.
  saveKeptCopy: "site.saveKeptCopy",
  // File › Close Site (#1016): back to the start screen.
  closeSite: "site.close",
  undo: "edit.undo",
  redo: "edit.redo",
  preview: "site.preview",
  previewOnPhone: "site.previewOnPhone",
  stopPhonePreview: "site.stopPhonePreview",
  // Shows the running phone preview's address again, from the title bar's cue (#1438).
  showPhonePreview: "site.showPhonePreview",
  // Save Page as Image… and as PDF… (5.22, OL-9).
  savePageImage: "site.savePageImage",
  savePagePdf: "site.savePagePdf",
  exportSite: "site.export",
  // The title bar's Site Check button (#1009): its panel, with what it found.
  siteCheck: "site.check",
  // Site › Version History and View › Undo History (#1165): their panels, from a menu.
  versionHistory: "site.versionHistory",
  undoHistory: "view.undoHistory",
  siteSettings: "site.settings",
  pageSettings: "page.settings",
  customCode: "site.customCode",
  // The Stylesheet panel (6.8): the site's custom.css, in Advanced mode.
  stylesheet: "site.stylesheet",
  settings: "app.settings",
  aiApps: "app.aiApps",
  publish: "site.publish",
  saveVersion: "site.saveVersion",
  pasteLinked: "edit.pasteLinked",
  // Find and Replace (6.2): its panel in the drawer, with the cursor in Find.
  findReplace: "edit.findReplace",
  // Style this ‹kind›… (3.13a): the Style tab's button, the quick actions and the element menu.
  styleThis: "edit.styleThis",
  // Notes on elements (UX-17, #868): the Edit menu's, the command box's and the element menu's.
  note: "edit.note",
  resolveNote: "edit.resolveNote",
  commandBox: "view.commandBox",
  nextRegion: "view.nextRegion",
  previousRegion: "view.previousRegion",
  zoomIn: "view.zoomIn",
  zoomOut: "view.zoomOut",
  zoomActual: "view.zoomActual",
  zoomFit: "view.zoomFit",
  /** The whole interface's zoom, not the canvas's: every window of the app. */
  interfaceZoomIn: "view.interfaceZoomIn",
  interfaceZoomOut: "view.interfaceZoomOut",
  interfaceZoomReset: "view.interfaceZoomReset",
  /** The canvas's View options with a key (#857): its outlines and its element names. */
  showOutlines: "view.showOutlines",
  elementNames: "view.elementNames",
  desktopView: "view.desktop",
  tabletView: "view.tablet",
  mobileView: "view.mobile",
  toggleLeftPanels: "view.toggleLeftPanels",
  toggleRightPanels: "view.toggleRightPanels",
  toggleDrawer: "view.toggleDrawer",
  resetPanels: "view.resetPanels",
  theme: "view.theme",
  editorMode: "view.editorMode",
  editorLevel: "view.editorLevel",
  help: "help.open",
  helpForElement: "help.forElement",
  // Help › Take the Tour (5.4a, OB-1).
  tour: "help.tour",
  // Help › Things You Can Ask the Assistant… (5.21, OL-8).
  assistantExamples: "help.assistantExamples",
  shortcuts: "help.shortcuts",
  tryExample: "help.tryExample",
  licences: "help.licences",
  // Help › Report a Problem (5.23, OL-10).
  reportProblem: "help.reportProblem",
  // Help › Diagnostics… (5.41, BD-2).
  diagnostics: "help.diagnostics",
  about: "help.about",
  // Open Crash Reports Folder (#2060): Help's, registered by `storage/crash-reports-command.ts`.
  openCrashReports: "help.openCrashReports",
  // The clipboard (1.37): the element's, and its style's.
  cut: "edit.cut",
  copy: "edit.copy",
  paste: "edit.paste",
  copyStyle: "edit.copyStyle",
  pasteStyle: "edit.pasteStyle",
  // Apply Look to Every… (#1714): the element's look onto its kind on the page or the site.
  applyLookOnPage: "edit.applyLookOnPage",
  applyLookOnSite: "edit.applyLookOnSite",
  // The canvas's and Layers' commands on the selection (1.35).
  duplicate: "edit.duplicate",
  delete: "edit.delete",
  moveUp: "edit.moveUp",
  moveDown: "edit.moveDown",
  editText: "edit.editText",
  clearText: "edit.clearText",
  rename: "edit.rename",
  toggleHidden: "edit.toggleHidden",
  // Moving the selection (SP-9): up, down and across the page's tree, and to its kind.
  selectParent: "edit.selectParent",
  selectChild: "edit.selectChild",
  selectPreviousSibling: "edit.selectPreviousSibling",
  selectNextSibling: "edit.selectNextSibling",
  selectPrevious: "edit.selectPrevious",
  selectNext: "edit.selectNext",
  selectSimilar: "edit.selectSimilar",
  // Shared sections (3.9): Edit › Shared Section's items and the element menu's.
  saveSharedSection: "edit.saveSharedSection",
  renameSharedSection: "edit.renameSharedSection",
  deleteSharedSection: "edit.deleteSharedSection",
  detachSharedSection: "edit.detachSharedSection",
  // The Add panel's Add from a File… (C7, #2165).
  addFromFile: "add.fromFile",
  // Site › Theme and Theme Studio (3.3).
  showTheme: "theme.show",
  themeStudio: "theme.studio",
  // The Stylesheet panel's commands (6.8): where a rule goes, and an element's look moved there.
  stylesheetTarget: "stylesheet.target",
  stylesheetMoveLook: "stylesheet.moveLook",
} as const;

/**
 * Commands whose ids are made from something else (`site.openRecent.<site's id>`): the family's
 * name, then a dot, then what follows. The usage summary counts them under the family's name.
 */
export const COMMAND_FAMILIES = ["site.openRecent", "page.goto", "help.page", "add.item"] as const;

/** A family of commands whose ids are made ({@link COMMAND_FAMILIES}). */
export type CommandFamily = (typeof COMMAND_FAMILIES)[number];

/**
 * A command's id: one of {@link COMMAND_IDS}, or a family's made id (`page.goto.<page's id>`).
 * The type takes a family's name and a dot with nothing after it (`page.goto.`) too, which no
 * command has: {@link isCommandId} and {@link commandFamilyOf} refuse it.
 * Text from outside the code (main's menu bar, a log) is narrowed with {@link isCommandId}.
 */
export type CommandId =
  | (typeof COMMAND_IDS)[keyof typeof COMMAND_IDS]
  | `${CommandFamily}.${string}`;

const IDS: ReadonlySet<string> = new Set(Object.values(COMMAND_IDS));

/**
 * The family whose made id `text` is (`page.goto` for `page.goto.<page's id>`): its name, a dot,
 * and something after it. None for any other text.
 */
export function commandFamilyOf(text: string): CommandFamily | undefined {
  return COMMAND_FAMILIES.find(
    (family) => text.startsWith(`${family}.`) && text.length > family.length + 1,
  );
}

/** Whether `text` is a command's id: a constant's, or a family's made id. */
export function isCommandId(text: string): text is CommandId {
  return IDS.has(text) || commandFamilyOf(text) !== undefined;
}
