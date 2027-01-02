import { addPanelArea } from "./add/area.js";
import { aiRequestsArea } from "./ai/area.js";
import { aiAppsArea } from "./ai-apps/area.js";
import { assistantOverlaysArea, assistantPanelArea } from "./assistant/area.js";
import { clipboardCommandsArea, styleCommandsArea } from "./clipboard/area.js";
import { codeTrustArea } from "./code-trust/area.js";
import { componentImportArea } from "./component-import/area.js";
import { componentReviewArea } from "./component-review/area.js";
import { editPanelArea } from "./edit-panel/area.js";
import {
  canvasCommandsArea,
  canvasPointerArea,
  canvasViewArea,
  customCssArea,
  elementCommandsArea,
  fieldDragsArea,
  siteCssArea,
} from "./editor/area.js";
import type { Area, EditorContext, WindowContext } from "./editor/areas.js";
import { createServices, type ServiceNeeds, type Services } from "./editor/services.js";
import { CanvasView, EDITOR_SERVICES, PanelControls, SiteWide } from "./editor/window-services.js";
import { elementMenuArea } from "./element-menu/area.js";
import { exportCommandArea } from "./export/area.js";
import { findReplacePanelArea } from "./find/area.js";
import { helpForElementArea } from "./help/area.js";
import { layersPanelArea } from "./layers/area.js";
import { linksArea } from "./links/area.js";
import { canvasImagesArea, mediaPanelArea, thumbnailsArea } from "./media/area.js";
import { canvasNavigationArea } from "./menu/area.js";
import { notesArea } from "./notes/area.js";
import { onboardingArea } from "./onboarding/area.js";
import { ownDrawingsArea } from "./own-drawings/area.js";
import { previewArea } from "./preview/area.js";
import { publishArea } from "./publish/area.js";
import { settingsArea } from "./settings/area.js";
import { sharedSectionCommandsArea } from "./shared-sections/area.js";
import {
  panelCommandsArea,
  reportProblemArea,
  siteWideArea,
  viewCommandsArea,
  viewTogglesArea,
} from "./shell/area.js";
import { shellArea } from "./shell/shell-area.js";
import { canvasItemArea, pageCommandsArea, sitePanelArea } from "./site/area.js";
import { siteCheckArea } from "./site-check/area.js";
import { canvasSettingsArea, siteCodeArea, siteSettingsArea } from "./site-settings/area.js";
import { closeSiteArea, keptCopyArea, saveSiteZipArea, startupNoticesArea } from "./start/area.js";
import { siteCommandsArea } from "./start/register-site-commands.js";
import { crashReportsArea } from "./storage/area.js";
import { stylesheetPanelArea } from "./stylesheet/area.js";
import { themePanelArea } from "./theme/area.js";
import {
  columnsToolbarArea,
  footerToolbarArea,
  headerToolbarArea,
  textToolbarsArea,
} from "./toolbars/area.js";
import { undoHistoryArea } from "./undo-history/area.js";
import { updatesArea } from "./updates/area.js";
import { versionHistoryArea } from "./versions/area.js";

/*
 * The composition root (2.20, B1): every area the editor window registers, in order. Menus, the
 * command box and each panel slot list what is registered in the order it registers, so an area's
 * place in its list is its place there.
 *
 * Two lists, for two moments. The editor's areas register around its canvas as the editor mounts
 * (those needing the canvas engine as each engine mounts): the Edit menu's commands, after Undo
 * and Redo. The window's register after the shell's own commands (New Site, About), as the window
 * mounts: so Export follows Site Settings in the File menu, and the view commands follow the panel
 * toggles in the View menu.
 */

/** The areas the editor registers (Editor), in order. */
export const EDITOR_AREAS: readonly Area<EditorContext>[] = [
  // First, so Undo and Redo head the Edit menu, and the Edit panel tops the right column.
  undoHistoryArea,
  editPanelArea,
  siteCssArea,
  // After the CSS its drawings need.
  ownDrawingsArea,
  customCssArea,
  canvasImagesArea,
  canvasSettingsArea,
  canvasItemArea,
  canvasNavigationArea,
  clipboardCommandsArea,
  styleCommandsArea,
  canvasCommandsArea,
  sharedSectionCommandsArea,
  elementCommandsArea,
  addPanelArea,
  fieldDragsArea,
  mediaPanelArea,
  thumbnailsArea,
  textToolbarsArea,
  headerToolbarArea,
  columnsToolbarArea,
  footerToolbarArea,
  // What the editor draws over the canvas for these areas (#2006).
  linksArea,
  assistantOverlaysArea,
  elementMenuArea,
  // Last: the window's canvas toolbar readout and panels' pointer, connected to each engine (#2006).
  canvasViewArea,
  canvasPointerArea,
];

/** The areas the window registers (App), in order. */
export const WINDOW_AREAS: readonly Area<WindowContext>[] = [
  // First: what changes more than the page shown asks, and holds the commands meanwhile (D7).
  siteWideArea,
  // The Help menu's own items, there with no site open, which the start screen has too (#2007).
  shellArea,
  reportProblemArea,
  // New Site, Open Site, Open Recent and the rest, heading File (#2008), as on the start screen.
  siteCommandsArea,
  sitePanelArea,
  pageCommandsArea,
  layersPanelArea,
  crashReportsArea,
  viewCommandsArea,
  codeTrustArea,
  componentImportArea,
  componentReviewArea,
  exportCommandArea,
  saveSiteZipArea,
  keptCopyArea,
  publishArea,
  versionHistoryArea,
  previewArea,
  settingsArea,
  siteSettingsArea,
  siteCodeArea,
  themePanelArea,
  notesArea,
  siteCheckArea,
  aiRequestsArea,
  aiAppsArea,
  assistantPanelArea,
  helpForElementArea,
  onboardingArea,
  // After onboarding, whose tour its notice waits for (#1740).
  startupNoticesArea,
  updatesArea,
  findReplacePanelArea,
  stylesheetPanelArea,
  // Last in File (#1016).
  closeSiteArea,
  // View's appearance, mode and level, and the panels', after the window's other commands, as App
  // and ShellLayout registered them.
  viewTogglesArea,
  panelCommandsArea,
];

/**
 * The services the window reads itself (#2006), listed as an area lists its own: the canvas
 * toolbar's readout, the panel commands' controls, which the layout attaches to (#2007), and when a
 * change waits for a version, which the last save before closing waits for too (#3261).
 */
export const APP_SERVICES: ServiceNeeds<WindowContext> = {
  id: "app",
  uses: [CanvasView, PanelControls, SiteWide],
};

/**
 * The services the window's areas and the editor's share (#984, #2006), made once from `window`,
 * before either list registers; App's and Editor's own reads are checked with them.
 */
export function createWindowServices(window: Omit<WindowContext, "use">): Services<WindowContext> {
  return createServices<WindowContext>(
    [...WINDOW_AREAS, ...EDITOR_AREAS, APP_SERVICES, EDITOR_SERVICES],
    window,
  );
}
