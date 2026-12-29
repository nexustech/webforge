import { toast } from "@webforge/editor-ui";
import type { Area, EditorContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { selectionCount } from "../editor/selection.js";
import { sharedCutConfirmation } from "../editor/shared-confirmations.js";
import { SiteWide } from "../editor/window-services.js";
import { importNotices, readWithNotice } from "../media/index.js";
import { followLayoutLock } from "../shell/preferences-store.js";
import { registerLookCommands } from "./apply-look.js";
import { registerClipboardCommands } from "./register-clipboard-commands.js";
import { registerStyleCommands } from "./style-clipboard.js";

/**
 * Cut, Copy and Paste of sections and elements (1.25), first among the canvas's actions, as in
 * other apps' menus (2.20, B1).
 */
export const clipboardCommandsArea: Area<EditorContext> = {
  id: "clipboardCommands",
  uses: [SiteWide],
  register: ({ api, engine, session, commands, preferences, use }) =>
    engine.whileMounted(({ connection }) => {
      const clipboardCommands = registerClipboardCommands(commands, session, {
        clipboard: {
          write: api.clipboard.write,
          read: readWithNotice(api.clipboard, api.media),
        },
        beforeAction: connection.flush,
        notify: importNotices(api.help),
        confirmSharedCut: sharedCutConfirmation(session, use(SiteWide)),
        level: () => preferences.getState().preferences.editorLevel,
      });
      const stopLock = followLayoutLock(preferences, clipboardCommands.setLayoutLocked);
      // Several selected elements (1.31): Cut and Copy act on one.
      const stopSelection = session.ui.subscribe((ui) =>
        clipboardCommands.setSelection(selectionCount(ui)),
      );
      return () => {
        stopSelection();
        stopLock();
        clipboardCommands.remove();
      };
    }),
};

/**
 * Copy Style and Paste Style (1.37), after Cut, Copy and Paste (2.20, B1); then Apply Look to
 * Every… on this page and on the site (2.27, ST-4).
 */
export const styleCommandsArea: Area<EditorContext> = {
  id: "styleCommands",
  uses: [SiteWide],
  register: ({ engine, session, commands, preferences, use }) =>
    engine.whileMounted(({ connection }) => {
      const styleCommands = registerStyleCommands(commands, session, connection.flush);
      const lookCommands = registerLookCommands(commands, session, {
        beforeAction: connection.flush,
        siteWide: use(SiteWide),
        notify: toast,
      });
      // Newest first: the layout locks, then the look's commands, then the style's.
      return disposers(
        styleCommands.remove,
        lookCommands.remove,
        ...[styleCommands, lookCommands].map((registered) =>
          followLayoutLock(preferences, registered.setLayoutLocked),
        ),
      ).dispose;
    }),
};
