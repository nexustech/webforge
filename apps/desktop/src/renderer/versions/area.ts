import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type PageId, VERSION_NAME_MAX } from "@webforge/model";
import { createElement } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import { Publishing, VersionHistory } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { NameDialog } from "../shell/NameDialog.js";
import { siteSession } from "../storage/index.js";
import {
  registerVersionHistoryPanel,
  VERSION_HISTORY_PANEL_ID,
} from "./register-version-history-panel.js";
import { createVersionActions } from "./version-actions.js";
import { createVersionList } from "./version-list.js";
import { versionPictures } from "./version-pictures.js";
import { registerVersionSettings } from "./versions-settings.js";
import { workingNotice } from "./working-notice.js";

/**
 * Version History (F-SITE-4, 4.6): its panel beside Undo History, File → Save Version…
 * (Ctrl/Cmd+Alt+S) with its name dialog, the automatic version before a change to every page
 * (`setBeforeSiteWideAction`, A21), and Versions kept in the app's Settings. Each version's
 * Republish… asks Publish to republish it, and the list is read again once a publish goes live
 * (4.6b). Each version main saves is given its picture a moment later, once it's drawn (#1561).
 * Registered once, with the window, on the opening of the site it was loaded for (R6).
 */
export const versionHistoryArea: Area<WindowContext> = {
  id: "versionHistory",
  uses: [Publishing],
  // Its list and actions, which AI apps' While you were away restores with (5.36).
  provides: [
    provide(VersionHistory, ({ api, session, commands, use }: WindowContext) => {
      const publishing = use(Publishing);
      const list = createVersionList(() => api.versions.list(siteSession()));
      const actions = createVersionActions({
        versions: api.versions,
        preview: api.preview,
        sessionId: siteSession,
        session,
        list,
        notify: {
          success: (message, next) => toast.success(message, next),
          error: (message) => toast.error(message),
          working: workingNotice,
        },
        restart: () => window.location.reload(),
        republish: (version) => publishing.republish(version),
        showHistory: () => void commands.run(COMMAND_IDS.versionHistory),
      });
      return { list, actions };
    }),
  ],
  register: ({
    api,
    session,
    commands,
    panels,
    siteWide,
    windowDialogs,
    settings,
    preferences,
    use,
  }) => {
    const publishing = use(Publishing);
    const { list, actions } = use(VersionHistory);

    const naming = createStore<{ readonly open: boolean }>(() => ({ open: false }));
    const askName = () => naming.setState({ open: true });
    const close = () => naming.setState({ open: false });
    function SaveVersion() {
      const { open } = useStore(naming);
      return createElement(NameDialog, {
        open,
        title: t("versionHistory.saveDialog.title"),
        description: t("versionHistory.saveDialog.description"),
        label: t("versionHistory.saveDialog.name"),
        initialValue: "",
        confirm: t("versionHistory.saveDialog.confirm"),
        maxLength: VERSION_NAME_MAX,
        onSubmit: (name) => {
          close();
          void actions.save(name);
        },
        onCancel: close,
      });
    }

    // Each version saved, the person's or main's own, is given its picture after (#1561), of the
    // page shown as it was saved.
    const pictures = versionPictures((version: { readonly id: string; readonly pageId: PageId }) =>
      actions.addPicture(version.id, version.pageId),
    );
    const stops = disposers(
      windowDialogs.register({ id: "saveVersion", component: SaveVersion, close }),
      commands.register({
        id: COMMAND_IDS.saveVersion,
        label: t("versionHistory.save"),
        menu: "file",
        run: askName,
      }),
      registerVersionHistoryPanel(panels, list, actions, askName),
      // Site › Version History, and the command box (#1165): its panel was only a tab's icon.
      commands.register({
        id: COMMAND_IDS.versionHistory,
        label: t("versionHistory.panelTitle"),
        menu: "site",
        run: () => panels.show(VERSION_HISTORY_PANEL_ID),
      }),
      siteWide.setBeforeSiteWideAction((action, options) =>
        actions.beforeSiteWide(action, options),
      ),
      registerVersionSettings(settings, preferences),
      // A publish saves a version, and a republish records where one went.
      publishing.onPublished(() => {
        void list.refresh();
      }),
      api.versions.onSaved((sessionId, id) => {
        if (sessionId === siteSession()) pictures.add({ id, pageId: session.ui.getState().pageId });
      }),
      () => pictures.stop(),
    );
    return () => {
      stops.dispose();
    };
  },
};
