import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import {
  findNode,
  type PageId,
  SHARED_SECTION_NAME_MAX,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import type { ComponentType } from "react";
import { disposers } from "../editor/disposers.js";
import type { EditorOverlayProps } from "../editor/editor-overlays.js";
import type { EditorSession } from "../editor/editor-session.js";
import { elementName } from "../editor/labels.js";
import { SHARED_REGIONS } from "../editor/shared-layout.js";
import {
  copySelection,
  deleteSharedSection,
  detachCopy,
  nameProblem,
  reachOf,
  renameSharedSection,
  type SharedSectionNaming,
  savableSection,
  saveAsSharedSection,
} from "../editor/shared-sections.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry, untilFirstUpdate } from "../shell/commands.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { DialogRequest } from "../shell/dialog-request.js";
import { NameDialog } from "../shell/NameDialog.js";

/**
 * Why Save as Shared Section is off for the selection, while it is (UR-11, #1773): nothing
 * selected; a linked copy, shared already; part of the shared Header or Footer, on every page
 * already; or an element, not a section of the page.
 */
function saveRefusal(
  site: SiteDoc,
  pageId: PageId,
  nodeId: string | null,
  inCopy: boolean,
): DisabledReasonText | undefined {
  if (nodeId === null) return reason("canvas.saveSharedSection.none");
  if (savableSection(site, pageId, nodeId) !== undefined) return undefined;
  if (inCopy) return reason("canvas.saveSharedSection.isCopy");
  const region = SHARED_REGIONS.find(
    (each) => findNode(site.layout[each], (node) => node.props.id === nodeId) !== undefined,
  );
  return region === undefined
    ? reason("canvas.saveSharedSection.select")
    : reason("canvas.saveSharedSection.inRegion", { region: t(`canvas.sharedRegion.${region}`) });
}

/**
 * Deletes shared section `id` (F-ED-23), first asking, with how many pages have a copy (D7), when
 * any does: its copies become normal sections there. One undo step.
 */
export function removeSharedSection(
  session: EditorSession,
  id: SharedSectionId,
  siteWide: Pick<SiteWideConfirm, "confirmSiteWide">,
): void {
  const site = session.history.document.getState();
  const shared = Object.hasOwn(site.sharedSections, id) ? site.sharedSections[id] : undefined;
  if (shared === undefined) return;
  const { pages } = reachOf(site, id);
  if (pages === 0) {
    deleteSharedSection(session, id);
    return;
  }
  void siteWide
    .confirmSiteWide({
      action: t("canvas.deleteSharedSection.title", {
        name: shared.name,
      }),
      description: t("canvas.deleteSharedSection.description"),
      confirm: t("canvas.deleteSharedSection.confirm"),
      destructive: false,
      skippable: true,
      affectedPages: pages,
    })
    .then((confirmed) => {
      if (confirmed) deleteSharedSection(session, id);
    });
}

/** What the shared-section commands take besides the registry and the session. */
type SharedSectionCommandsDeps = {
  /** Records the canvas's pending edits first. */
  readonly beforeAction: () => void;
  /** Asks for a shared section's name, to save or rename it. */
  readonly askName: (naming: SharedSectionNaming) => void;
  /** Asks before Delete removes copies from pages (D7). */
  readonly siteWide: Pick<SiteWideConfirm, "confirmSiteWide">;
};

/**
 * Registers the shared-section commands (1.29, F-ED-23) in the Edit menu and the command box:
 * *Save as shared section…* for a section of the page itself; *Rename shared section…*, *Detach
 * from shared section* and *Delete shared section…* for an element of a copy. Save and Rename ask
 * for a name (`askName`); Delete asks first when copies are on pages (D7, `siteWide`). All change
 * the layout, so Content mode's lock (M3) turns them off. Returns a function that removes them,
 * and one that follows the lock.
 */
export function registerSharedSectionCommands(
  registry: CommandRegistry,
  session: EditorSession,
  { beforeAction, askName, siteWide }: SharedSectionCommandsDeps,
): { readonly remove: () => void; readonly setLayoutLocked: (locked: boolean) => void } {
  let locked = false;
  /** The element of a copy selected on the page shown, if one is. */
  const selectedCopy = () => {
    const { pageId, nodeId } = session.ui.getState();
    return copySelection(session.history.document.getState(), pageId, nodeId);
  };
  const removers = disposers(
    registry.register({
      id: COMMAND_IDS.saveSharedSection,
      label: t("canvas.saveSharedSection"),
      menu: "edit",
      ...untilFirstUpdate(),
      run: () => {
        beforeAction();
        const { pageId, nodeId } = session.ui.getState();
        const section = savableSection(session.history.document.getState(), pageId, nodeId);
        if (section === undefined) return;
        const name = elementName(section, session.library);
        askName({ kind: "save", suggested: name.slice(0, SHARED_SECTION_NAME_MAX) });
      },
    }),
    registry.register({
      id: COMMAND_IDS.renameSharedSection,
      label: t("canvas.renameSharedSection"),
      menu: "edit",
      ...untilFirstUpdate(),
      run: () => {
        beforeAction();
        const selected = selectedCopy();
        if (selected === undefined) return;
        askName({ kind: "rename", id: selected.shared.id, suggested: selected.shared.name });
      },
    }),
    registry.register({
      id: COMMAND_IDS.detachSharedSection,
      label: t("canvas.detachSharedSection"),
      menu: "edit",
      ...untilFirstUpdate(),
      run: () => {
        beforeAction();
        detachCopy(session);
      },
    }),
    registry.register({
      id: COMMAND_IDS.deleteSharedSection,
      label: t("canvas.deleteSharedSection"),
      menu: "edit",
      ...untilFirstUpdate(),
      run: () => {
        beforeAction();
        const selected = selectedCopy();
        if (selected !== undefined) removeSharedSection(session, selected.shared.id, siteWide);
      },
    }),
  );
  const update = () => {
    const site = session.history.document.getState();
    const { pageId, nodeId, others = [] } = session.ui.getState();
    // One section at a time: not while several elements are selected (1.31).
    const notOne = locked
      ? reason("shell.disabled.layoutLocked")
      : others.length > 0
        ? reason("canvas.sharedSection.selectOne")
        : undefined;
    registry.update(
      COMMAND_IDS.saveSharedSection,
      availability(notOne ?? saveRefusal(site, pageId, nodeId, selectedCopy() !== undefined)),
    );
    const inCopy = availability(
      notOne ??
        (selectedCopy() === undefined ? reason("canvas.sharedSection.selectCopy") : undefined),
    );
    for (const id of [
      COMMAND_IDS.renameSharedSection,
      COMMAND_IDS.detachSharedSection,
      COMMAND_IDS.deleteSharedSection,
    ]) {
      registry.update(id, inCopy);
    }
  };
  update();
  const stopUi = session.ui.subscribe(update);
  const stopDocument = session.history.document.subscribe(update);
  return {
    remove: () => {
      stopUi();
      stopDocument();
      removers.dispose();
    },
    setLayoutLocked: (next) => {
      locked = next;
      update();
    },
  };
}

/**
 * Asks for a shared section's name (F-ED-23), refusing one another shared section has: to save the
 * selected section as one ("Saved “Opening hours” as a shared section"), or to rename one
 * ("Renamed “Hours” to “Opening hours”"). One step either way.
 */
export function SharedSectionNameDialog({
  session,
  naming,
  onClose,
}: {
  readonly session: EditorSession;
  /** What the name is for; the dialog is closed while this is null. */
  readonly naming: SharedSectionNaming | null;
  readonly onClose: () => void;
}) {
  const rename = naming?.kind === "rename" ? naming : undefined;
  return (
    <NameDialog
      open={naming !== null}
      title={t(
        rename === undefined
          ? "canvas.saveSharedSection.title"
          : "canvas.renameSharedSection.title",
      )}
      {...(rename === undefined ? { description: t("canvas.saveSharedSection.description") } : {})}
      label={t("canvas.saveSharedSection.name")}
      initialValue={naming?.suggested ?? ""}
      maxLength={SHARED_SECTION_NAME_MAX}
      confirm={t(
        rename === undefined
          ? "canvas.saveSharedSection.confirm"
          : "canvas.renameSharedSection.confirm",
      )}
      problem={(name) => nameProblem(session.history.document.getState(), name, rename?.id)}
      onSubmit={(name) => {
        onClose();
        if (rename === undefined) saveAsSharedSection(session, name);
        else renameSharedSection(session, rename.id, name);
      }}
      onCancel={onClose}
    />
  );
}

/**
 * The shared section's name dialog as the editor draws it (#2006), open while `naming` (the
 * `SharedSectionNamingRequest` service) holds what the name is for: saving a section as one, or
 * renaming one.
 */
export function sharedSectionNameOverlay(
  naming: DialogRequest<SharedSectionNaming>,
): ComponentType<EditorOverlayProps> {
  return function SharedSectionNameOverlay({ session }: EditorOverlayProps) {
    const asked = naming.useOpen();
    return (
      <SharedSectionNameDialog
        session={session}
        naming={asked?.value ?? null}
        onClose={naming.close}
      />
    );
  };
}
