import { FieldRenderersProvider, toast, useEditorLevel } from "@webforge/editor-ui";
import { createTextEditor } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { SlidersHorizontalIcon } from "lucide-react";
import { createStore } from "zustand/vanilla";
import type { EditPanelPreferences } from "../../shared/ipc/prefs.js";
import { APPEARANCE_GROUP_ID, LOOK_COMMANDS } from "../clipboard/index.js";
import { pageAnchors } from "../code-editor/index.js";
import type { Area, EditorContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { EditPanelHost, type EditPanelHostProps } from "../editor/editing/EditPanelHost.js";
import { type ItemCssServices, itemCssThrough } from "../editor/editing/ItemCssView.js";
import { selectedOn } from "../editor/field-target.js";
import { itemCssApi } from "../editor/item-css.js";
import { provide } from "../editor/services.js";
import {
  ItemToShow,
  OwnDrawings,
  OwnThemes,
  SiteWide,
  TrustedCode,
} from "../editor/window-services.js";
import { fieldRenderers } from "../fields/index.js";
import { HelpButton } from "../help/index.js";
import { reasonOf } from "../shell/CommandLabel.js";
import { useCommand, useCommandRegistry } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import { type PreferencesStore, usePreferences } from "../shell/preferences-store.js";
import { oneOffToOwn, THEME_PANEL_ID } from "../theme/index.js";
import { KeepCodeNotice } from "./KeepCodeNotice.js";
import { type LargerCode, LargerCodeDialog, openLargerCode } from "./LargerCodeDialog.js";
import { UnstyledNotice } from "./UnstyledNotice.js";

/** `preferences` with `closed` as the option groups closed for component `type` (UX-13). */
function withClosedGroups(
  preferences: EditPanelPreferences,
  type: string,
  closed: readonly string[],
): EditPanelPreferences {
  const others = Object.entries(preferences.closedGroups).filter(([each]) => each !== type);
  return {
    closedGroups: Object.fromEntries(
      closed.length === 0 ? others : [...others, [type, [...closed]]],
    ),
  };
}

/**
 * The Edit panel as the preferences have it: with the Advanced tab in Advanced mode, the Content
 * tab only in Content mode (R9), and the option groups the person closed (UX-13). The Appearance
 * group's right-click menu has *Apply Look to Every…* (2.27), the Edit menu's own commands, and the
 * Style tab *Style this ‹kind›…* (3.13a).
 */
function PreferredEditPanel({
  preferences,
  itemCss,
  ...props
}: Omit<
  EditPanelHostProps,
  | "contentOnly"
  | "closedGroups"
  | "onClosedGroupsChange"
  | "groupActions"
  | "styleAction"
  | "itemCss"
> & {
  readonly preferences: PreferencesStore;
  /** The CSS tab's worker and clipboard (#668), in Advanced mode. */
  readonly itemCss: Omit<ItemCssServices, "onOpenStylesheet">;
}) {
  const advanced = useEditorLevel() === "advanced";
  const contentOnly = usePreferences(preferences, (state) => state.mode !== "design");
  const closedGroups = usePreferences(
    preferences,
    (state) => state.preferences.editPanel.closedGroups,
  );
  const registry = useCommandRegistry();
  // The Appearance group's own actions (2.27): its look given to every other one of the kind.
  const onPage = useCommand(LOOK_COMMANDS.page);
  const onSite = useCommand(LOOK_COMMANDS.site);
  // The Style tab's *Style this ‹kind›…* (3.13a), while the selection has a look to style.
  const styleThis = useCommand(COMMAND_IDS.styleThis);
  // The Advanced tab's CSS points at the Stylesheet panel (3.14, 6.8).
  const stylesheet = useCommand(COMMAND_IDS.stylesheet);
  const appearance = [onPage, onSite].flatMap((command) =>
    command === undefined
      ? []
      : [
          {
            label: command.label,
            unavailable: reasonOf(command),
            onSelect: () => void registry.run(command.id),
          },
        ],
  );
  return (
    <EditPanelHost
      {...props}
      groupActions={(id) => (id === APPEARANCE_GROUP_ID ? appearance : [])}
      styleAction={
        styleThis === undefined || styleThis.enabled === false
          ? undefined
          : { label: styleThis.label, onSelect: () => void registry.run(styleThis.id) }
      }
      headingAside={<HelpButton topic="editPanel" />}
      contentOnly={contentOnly}
      itemCss={
        advanced
          ? {
              ...itemCss,
              onOpenStylesheet:
                stylesheet === undefined ? undefined : () => void registry.run(stylesheet.id),
            }
          : undefined
      }
      closedGroups={closedGroups}
      onClosedGroupsChange={(type, closed) =>
        preferences.change({
          editPanel: withClosedGroups(preferences.getState().preferences.editPanel, type, closed),
        })
      }
    />
  );
}

/**
 * The Edit panel (1.14), in place of Puck's own fields, in the right column's top (#668, A21).
 * Registered once: it follows the editor level and the mode (Content shows its Content tab only)
 * itself, so a switch redraws it alone (R9). The fields the app draws itself (R11, fields/) reach
 * main through `ctx.api`.
 */
export const editPanelArea: Area<EditorContext> = {
  id: "editPanel",
  provides: [provide(ItemToShow, () => createStore(() => ({})))],
  uses: [SiteWide, OwnThemes, OwnDrawings, TrustedCode],
  register: ({ api, session, panels, overlays, preferences, engine, imagePicks, use }) => {
    // Images, links, icons, and colours with the theme's own colours and a contrast warning (1.37,
    // UX-25); a one-off colour offered as one of the person's colours, through the theme's edits,
    // asking as the Theme tab does (TC-3).
    const itemToShow = use(ItemToShow);
    const trust = use(TrustedCode);
    const renderers = fieldRenderers({
      api,
      session,
      preferences,
      imagePicks,
      itemToShow,
      createTextEditor,
      code: {
        allowListConfirmed: trust.allowListConfirmed,
        anchors: () => {
          const site = session.history.document.getState();
          const { pageId, nodeId } = session.ui.getState();
          const selected = selectedOn(site, pageId, nodeId);
          // On this page alone; the Header's, a shared section's and a design's show on others.
          return selected !== undefined &&
            selected.home === undefined &&
            selected.inCopy === undefined
            ? pageAnchors(site, pageId)
            : undefined;
        },
      },
      toOwn: oneOffToOwn(session, {
        siteWide: use(SiteWide),
        names: use(OwnThemes),
        notify: (message) => toast(message),
      }),
    });
    const css = itemCssThrough(api);
    const drawings = use(OwnDrawings);
    const itemCss = {
      ...css,
      api: itemCssApi(css.api, session, drawings),
      drawings: drawings.count,
    };
    const larger = createDialogRequest<LargerCode>();
    function Larger() {
      return (
        <LargerCodeDialog
          request={larger}
          session={session}
          renderers={renderers}
          flush={() => engine.flush()}
        />
      );
    }
    function Edit() {
      return (
        <FieldRenderersProvider renderers={renderers}>
          <PreferredEditPanel
            session={session}
            preferences={preferences}
            itemCss={itemCss}
            itemToShow={itemToShow}
            notice={(id) => (
              <>
                <KeepCodeNotice id={id} trust={trust} />
                <UnstyledNotice id={id} session={session} unstyled={drawings.unstyled} />
              </>
            )}
            flush={() => engine.flush()}
            onOpenCode={(place, names) => openLargerCode(larger, session, place, names)}
            // An Appearance field's source shows in the Theme tab, or a kind's look in Theme
            // Studio, which the Theme tab's registration opens (3.12, CT-3).
            revealSource={(target) => panels.show(THEME_PANEL_ID, target)}
          />
        </FieldRenderersProvider>
      );
    }
    return disposers(
      panels.register({
        id: "edit",
        slot: "right.top",
        title: t("editPanel.title"),
        icon: SlidersHorizontalIcon,
        component: Edit,
      }),
      overlays.register({ id: "largerCode", component: Larger, close: larger.close }),
    ).dispose;
  },
};
