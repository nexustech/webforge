import {
  Button,
  ConfirmDialog,
  DropdownMenuItem,
  DropdownMenuSeparator,
  EmptyState,
  Loading,
  RowActions,
  ScrollArea,
  useMenuDialog,
  useRowMenus,
} from "@webforge/editor-ui";
import { formatFacts, formatFileSize, reason, t } from "@webforge/i18n";
import { VERSION_NAME_MAX } from "@webforge/model";
import { ArchiveRestoreIcon, BrushCleaningIcon, InfoIcon, SaveIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { mediaImageUrl } from "../../shared/ipc/media.js";
import type { VersionSummary } from "../../shared/ipc/versions.js";
import { callMain } from "../call-main.js";
import { type AskFirst, useAsksFirst } from "../editor/ask-first.js";
import type { VersionActions, VersionListState } from "../editor/version-history.js";
import { NameDialog } from "../shell/NameDialog.js";
import { useSavedByMain } from "../shell/use-saved-by-main.js";
import { savedName, versionDate, versionName, versionPublished } from "./version-words.js";

/** Props of {@link VersionHistoryPanel}. */
export type VersionHistoryPanelProps = {
  readonly state: VersionListState;
  readonly actions: Pick<
    VersionActions,
    "preview" | "restore" | "republish" | "rename" | "keep" | "remove" | "openAsNewSite" | "cleanUp"
  >;
  /** Save Version…: asks for the version's name. */
  readonly onSave: () => void;
  /** Stops suggesting Clean up for this opening (#2247). */
  readonly onDismissCleanUp: () => void;
  /**
   * The person's *Ask before changes…* (#2543): off, Restore is made at once, with a notice that
   * offers Undo. Delete always asks: Undo can't bring a version back.
   */
  readonly askFirst: AskFirst;
  /** How dates are written; the computer's way when left out. */
  readonly locale?: string;
};

/** A question before what a version's menu does. */
type Asked = { readonly kind: "restore" | "delete"; readonly version: VersionSummary };

/**
 * What a version's menu opens once it has closed: a question, the Rename dialog, or Publish's
 * destinations.
 */
type MenuChoice =
  | Asked
  | { readonly kind: "republish"; readonly version: VersionSummary }
  | { readonly kind: "rename"; readonly version: VersionSummary };

/**
 * Version History (F-SITE-4, 4.6): the site's versions, newest first, each with a picture of the
 * canvas, its name (or why {appName} saved it), when, whether the person keeps it, and where and
 * when it was last published; Save Version…; and for each, Preview, Restore…, Republish…, Open as
 * New Site…, Rename… (#1484), Keep This Version or Stop Keeping for one {appName} saved (#1494)
 * and Delete…, Restore and Delete asked about first. Beside Undo History in the left column's
 * bottom (A21), with the space the versions use.
 */
export function VersionHistoryPanel({
  state,
  actions,
  onSave,
  onDismissCleanUp,
  askFirst,
  locale,
}: VersionHistoryPanelProps) {
  // Whether Restore asks first (#2543), which its "…" says (T8).
  const asks = useAsksFirst(askFirst);
  const listing = state.status === "ready" ? state.value : undefined;
  const [asked, setAsked] = useState<Asked | null>(null);
  // The version being renamed, kept while its dialog closes so its lines stay as they were.
  const [renaming, setRenaming] = useState<{
    readonly version: VersionSummary;
    readonly open: boolean;
  } | null>(null);
  const closeRename = () =>
    setRenaming((shown) => (shown === null ? null : { ...shown, open: false }));
  const rename = useSavedByMain(renaming?.open === true, closeRename);
  // What an empty name puts back, said before and once it's empty.
  const saved = renaming === null ? "" : savedName(renaming.version);
  const [busy, setBusy] = useState(false);
  // Why its buttons are off while one works (#2187).
  const off = busy && reason("versionHistory.busy");
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    // What an action expects to go wrong it says itself; this is for the rest (#990).
    void callMain(work, { context: "versions.action", failed: t("action.failed") }).then(() =>
      setBusy(false),
    );
  };
  // A right-click on a version opens its "…" menu's items at the pointer (#1446).
  const rowMenus = useRowMenus();
  // Opened once the menu has closed, so the dialog keeps the focus.
  const menuDialog = useMenuDialog<MenuChoice>((choice) => {
    if (choice.kind === "republish") actions.republish(choice.version);
    else if (choice.kind === "rename") setRenaming({ version: choice.version, open: true });
    else if (choice.kind === "restore" && !askFirst.asks()) {
      // Not asked, as the person chose: its notice offers Undo.
      run(() => actions.restore(choice.version, { unasked: true }));
    } else setAsked(choice);
  });
  const answer = () => {
    const question = asked;
    setAsked(null);
    if (question === null) return;
    run(() =>
      question.kind === "restore"
        ? actions.restore(question.version)
        : actions.remove(question.version),
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-end gap-2 border-b px-2 py-1.5">
        <Button variant="outline" size="sm" onClick={onSave} unavailable={off}>
          <SaveIcon aria-hidden />
          {t("versionHistory.save")}
        </Button>
      </div>
      {listing?.cleanUpFrees !== undefined ? (
        // What Clean up would give back, once it's worth it (#2247): a suggestion, so it can go.
        <div className="flex items-start gap-2 border-b px-2 py-1.5">
          <InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <p className="m-0 min-w-0 flex-1 text-xs" role="status">
            {t("versionHistory.cleanUpSuggested", { size: formatFileSize(listing.cleanUpFrees) })}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("versionHistory.cleanUpSuggestedDismiss")}
            tooltip={t("versionHistory.cleanUpSuggestedDismiss")}
            onClick={onDismissCleanUp}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      ) : null}
      <ScrollArea className="min-h-0 flex-1">
        <Loading busy={state.status === "loading"} className="items-start p-3 text-xs">
          {t("versionHistory.loading")}
        </Loading>
        {listing === undefined ? (
          // There and empty while they're found, so its words are read out when they come.
          <p
            className={
              state.status === "failed" ? "m-0 p-3 text-xs text-muted-foreground" : "sr-only"
            }
            role="status"
          >
            {state.status === "failed" ? t("versionHistory.loadFailed") : null}
          </p>
        ) : listing.versions.length === 0 ? (
          <EmptyState icon={ArchiveRestoreIcon}>{t("versionHistory.empty")}</EmptyState>
        ) : (
          <ol aria-label={t("versionHistory.list")} className="flex flex-col gap-0.5 p-1">
            {listing.versions.map((version) => {
              const name = versionName(version);
              const published = versionPublished(version, locale);
              return (
                <li
                  key={version.id}
                  className="version-history__version group flex items-start gap-2 rounded-sm px-1.5 py-1 hover:bg-hover"
                  // Its "…" menu's items at the pointer (#1446), unless a change is under way.
                  onContextMenu={busy ? undefined : rowMenus.of(version.id).onContextMenu}
                >
                  {version.thumbnailHash === undefined ? (
                    <span
                      aria-hidden
                      className="flex h-9 w-14 shrink-0 items-center justify-center rounded-xs border bg-muted text-muted-foreground"
                    >
                      <ArchiveRestoreIcon className="size-4" />
                    </span>
                  ) : (
                    <img
                      src={mediaImageUrl({ hash: version.thumbnailHash }, "original")}
                      alt=""
                      className="h-9 w-14 shrink-0 rounded-xs border bg-muted object-cover object-top"
                    />
                  )}
                  {/* Each line wraps rather than cutting, so all of it can be read, by the
                      keyboard too: the row has no control round its text (#1867). */}
                  <div className="min-w-0 flex-1 break-words">
                    <p className="m-0 text-xs font-medium">{name}</p>
                    <p className="m-0 text-xs text-muted-foreground">
                      {formatFacts([
                        versionDate(version, locale),
                        ...(version.reason === "manual" ? [] : [t("versionHistory.automatic")]),
                        ...(version.keptBy === "person" ? [t("versionHistory.kept")] : []),
                      ])}
                    </p>
                    {published === undefined ? null : (
                      <p className="m-0 text-xs text-muted-foreground">{published}</p>
                    )}
                  </div>
                  <RowActions
                    label={t("versionHistory.actions", { name })}
                    menu={rowMenus.of(version.id)}
                    menuDialog={menuDialog}
                    unavailable={off}
                    className=""
                    items={() => (
                      <>
                        <DropdownMenuItem onSelect={() => run(() => actions.preview(version))}>
                          {t("versionHistory.preview")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => menuDialog.choose({ kind: "restore", version })}
                        >
                          {t(asks ? "versionHistory.restore" : "versionHistory.restoreAtOnce")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => menuDialog.choose({ kind: "republish", version })}
                        >
                          {t("versionHistory.republish")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => run(() => actions.openAsNewSite(version))}
                        >
                          {t("versionHistory.openAsNewSite")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => menuDialog.choose({ kind: "rename", version })}
                        >
                          {t("versionHistory.rename")}
                        </DropdownMenuItem>
                        {/* Left out, not greyed out, where it can't apply: the person's own
                            versions and the live site's are kept anyway (#1494). */}
                        {version.reason === "manual" || version.keptBy === "live-site" ? null : (
                          <DropdownMenuItem
                            onSelect={() =>
                              run(() => actions.keep(version, version.keptBy !== "person"))
                            }
                          >
                            {t(
                              version.keptBy === "person"
                                ? "versionHistory.stopKeeping"
                                : "versionHistory.keep",
                            )}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => menuDialog.choose({ kind: "delete", version })}
                        >
                          {t("versionHistory.delete")}
                        </DropdownMenuItem>
                      </>
                    )}
                  />
                </li>
              );
            })}
          </ol>
        )}
      </ScrollArea>
      {listing !== undefined ? (
        // The space the versions use, and Clean up (P3).
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1.5">
          <span className="truncate text-xs text-muted-foreground">
            {listing.versions.length > 0
              ? t("versionHistory.space", { size: formatFileSize(listing.bytes) })
              : null}
          </span>
          <Button
            variant="ghost"
            size="sm"
            tooltip={t("versionHistory.cleanUpHelp")}
            onClick={() => run(() => actions.cleanUp())}
            unavailable={off}
          >
            <BrushCleaningIcon aria-hidden />
            {t("versionHistory.cleanUp")}
          </Button>
        </div>
      ) : null}
      {renaming === null ? null : (
        <NameDialog
          open={renaming.open}
          title={t("versionHistory.rename.title")}
          label={t("versionHistory.rename.name")}
          initialValue={versionName(renaming.version)}
          confirm={t("versionHistory.rename.confirm")}
          maxLength={VERSION_NAME_MAX}
          // Only while emptying it would change the name: not for the saved name, unrenamed.
          describe={(typed) =>
            renaming.version.renamed === undefined && typed === saved
              ? undefined
              : t("versionHistory.rename.emptyHint", { name: saved })
          }
          empty={t("versionHistory.rename.empty", { name: saved })}
          onSubmit={(name) => rename.save(() => actions.rename(renaming.version, name))}
          refused={rename.refused}
          onCancel={closeRename}
        />
      )}
      {asked === null ? null : (
        <ConfirmDialog
          open
          title={t(
            asked.kind === "restore"
              ? "versionHistory.restore.title"
              : "versionHistory.delete.title",
            { name: versionName(asked.version) },
          )}
          description={t(
            asked.kind === "restore"
              ? "versionHistory.restore.description"
              : "versionHistory.delete.description",
            { date: versionDate(asked.version, locale) },
          )}
          confirm={t(
            asked.kind === "restore"
              ? "versionHistory.restore.confirm"
              : "versionHistory.delete.confirm",
          )}
          cancel={t("versionHistory.cancel")}
          destructive={asked.kind === "delete"}
          onConfirm={answer}
          onCancel={() => setAsked(null)}
          dontAskAgain={asked.kind === "restore" ? askFirst.dontAskAgain : undefined}
        />
      )}
    </div>
  );
}
