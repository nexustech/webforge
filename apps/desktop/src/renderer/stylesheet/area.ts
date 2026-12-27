import type { Area, WindowContext } from "../editor/areas.js";
import { itemCssApi } from "../editor/item-css.js";
import { OwnDrawings, TrustedCode } from "../editor/window-services.js";
import { registerStylesheetPanel } from "./register-stylesheet-panel.js";

/**
 * The Stylesheet panel (CT-8, 6.8): the site's own `custom.css` in a code editor in the bottom
 * drawer, in Advanced mode, live on the canvas, with *Target this element* and *Move this look to
 * CSS* for the selected element.
 */
export const stylesheetPanelArea: Area<WindowContext> = {
  id: "stylesheetPanel",
  uses: [TrustedCode, OwnDrawings],
  register: ({ api, panels, session, commands, preferences, use }) =>
    registerStylesheetPanel({
      session,
      panels,
      commands,
      preferences,
      canvas: () => ({
        ...api.canvas,
        ...itemCssApi(api.canvas, session, use(OwnDrawings)),
      }),
      allowListConfirmed: use(TrustedCode).allowListConfirmed,
    }),
};
