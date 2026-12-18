import { t } from "@webforge/i18n";
import { ArchiveRestoreIcon } from "lucide-react";
import { useEffect } from "react";
import { useStore } from "zustand";
import type { AskFirst } from "../editor/ask-first.js";
import type { VersionActions, VersionList } from "../editor/version-history.js";
import type { PanelRegistry } from "../shell/panels.js";
import { VersionHistoryPanel } from "./VersionHistoryPanel.js";

/** Version History's panel id: Site › Version History shows it (#1165). */
export const VERSION_HISTORY_PANEL_ID = "versionHistory";

/** What Version History's panel takes besides the panels. */
type VersionHistoryPanelDeps = {
  /** The site's versions, listed again each time the panel is shown. */
  readonly list: VersionList;
  /** What each version's menu does. */
  readonly actions: Pick<
    VersionActions,
    "preview" | "restore" | "republish" | "rename" | "keep" | "remove" | "openAsNewSite" | "cleanUp"
  >;
  /** *Save a Version…*: asks for its name. */
  readonly onSave: () => void;
  /** The person's *Ask before changes…* (#2543), which Restore reads. */
  readonly askFirst: AskFirst;
};

/**
 * Adds Version History beside Undo History in the left column's bottom (A21), listing the site's
 * versions each time it's shown. Returns a function that removes it.
 */
export function registerVersionHistoryPanel(
  panels: PanelRegistry,
  { list, actions, onSave, askFirst }: VersionHistoryPanelDeps,
): () => void {
  function VersionHistory() {
    const state = useStore(list.state);
    // Again each time it's shown: the daily version is saved by main, with the day's first change.
    useEffect(() => {
      void list.refresh();
    }, []);
    return (
      <VersionHistoryPanel
        state={state}
        actions={actions}
        onSave={onSave}
        askFirst={askFirst}
        onDismissCleanUp={() => list.dismissCleanUp()}
      />
    );
  }
  return panels.register({
    id: VERSION_HISTORY_PANEL_ID,
    slot: "left.bottom",
    title: t("versionHistory.panelTitle"),
    description: t("versionHistory.panelDescription"),
    icon: ArchiveRestoreIcon,
    component: VersionHistory,
  });
}
