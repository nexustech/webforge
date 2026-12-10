import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  clipFileName,
  toast,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { ProjectApi, RecentSite } from "../../shared/ipc/project.js";
import { callMain } from "../call-main.js";
import { disposers } from "../editor/disposers.js";
import { useCommandRegistry } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability } from "../shell/commands.js";
import { openSiteWith } from "./open-site.js";

/** How many sites File › Open Recent lists (PF-1). */
const OPEN_RECENT_MAX = 5;

/** The Recent list as the window shows it too (the start screen), which lists it again on a change. */
export type ShownRecentSites = {
  /** `undefined` until it is first listed. */
  readonly sites: readonly RecentSite[] | undefined;
  /** Lists it again: a site was opened, taken off it, or it was cleared. */
  readonly changed: () => void;
};

/** Props of {@link OpenRecent}. */
export type OpenRecentProps = {
  /** Lists, opens and clears the recent sites; injectable for tests. Defaults to the preload API. */
  readonly project?: Pick<ProjectApi, "listRecent" | "openRecent" | "clearRecent"> | undefined;
  /** Starts the window over with the newly opened site; injectable for tests. */
  readonly restart?: (() => void) | undefined;
  /** The Recent list the window shows (the start screen's); listed here when left out. */
  readonly recent?: ShownRecentSites | undefined;
};

/** The calls File › Open Recent makes: `project`, or the preload API's. */
const projectApi = (project: OpenRecentProps["project"]) => project ?? window.webforge.project;

/**
 * The recent sites, read when called, as SiteCommands' are. A list that can't be read is an empty
 * one, as on the start screen, and says so (#1971).
 */
const readRecent = (project: OpenRecentProps["project"]) =>
  callMain(() => projectApi(project).listRecent(), {
    context: "site.recent",
    failed: t("site.start.listUnreadable"),
  }).then((sites) => sites ?? []);

/** `text`, cut short with an ellipsis past `max` characters, as a menu item's label stays short. */
const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/** A site's label in the submenu: its name, and its folder when another shown shares the name. */
function labelOf(site: RecentSite, shown: readonly RecentSite[]): string {
  const name = clip(site.name, 50);
  const shared = shown.some((other) => other.id !== site.id && other.name === site.name);
  if (!shared) return name;
  return t("command.openRecent.inFolder", {
    name,
    // A file's name keeps its .wforge, cut in the middle (#1767); a folder's is cut at its end.
    folder: site.folder === "" ? clipFileName(site.fileName, 25) : clip(site.folder, 25),
  });
}

/**
 * File › Open Recent's submenu (3.18, PF-1): the {@link OPEN_RECENT_MAX} most recently opened
 * sites, pinned or not, then Clear Recent, which asks first and keeps the pinned ones; with none,
 * a disabled No recent sites. The site open now is shown off. Open Recent itself is registered by
 * `SiteCommands`, after Open Site…; the command box lists each site as "Open Recent: ‹name›"
 * (F-ED-26). A site opens as the start screen's Recent list opens it: main saves the open site
 * first, and a file that has gone is taken off the list, with the start screen's message as a
 * toast. The renderer knows a site by its id only, never its path.
 */
export function OpenRecent({ project, restart, recent }: OpenRecentProps) {
  const registry = useCommandRegistry();
  const [listed, setListed] = useState<readonly RecentSite[]>();
  const [confirming, setConfirming] = useState(false);
  const owned = recent === undefined;

  useEffect(() => {
    if (!owned) return;
    let current = true;
    void readRecent(project).then((sites) => {
      if (current) setListed(sites);
    });
    return () => {
      current = false;
    };
  }, [project, owned]);

  const sites = recent === undefined ? listed : recent.sites;
  const changed = recent?.changed;
  // Most recently opened first, pinned or not (the start screen lists the pinned first).
  const latest = useMemo(
    () =>
      [...(sites ?? [])]
        .sort((a, b) => b.lastOpened.localeCompare(a.lastOpened))
        .slice(0, OPEN_RECENT_MAX),
    [sites],
  );
  const anyUnpinned = sites?.some((site) => !site.pinned) ?? false;

  // The list read again after a site turned out to be missing: the start screen's, else this one's.
  // An effect event, so the commands below aren't registered again when `changed` is a new function
  // (ADR 0010: correctness never depends on memoization, R2).
  const relist = useEffectEvent(() => {
    if (changed !== undefined) {
      changed();
      return;
    }
    void readRecent(project).then(setListed);
  });

  useEffect(() => {
    const submenu = COMMAND_IDS.openRecent;
    const removes = disposers(
      ...(latest.length === 0
        ? [
            registry.register({
              id: COMMAND_IDS.noRecent,
              label: t("command.noRecent"),
              submenu,
              ...availability(reason("command.noRecent.reason")),
              run: () => undefined,
            }),
          ]
        : [
            ...latest.map((site) =>
              registry.register({
                id: `${COMMAND_IDS.openRecent}.${site.id}`,
                label: labelOf(site, latest),
                paletteLabel: t("command.openRecent.palette", { name: labelOf(site, latest) }),
                // Found by its file and folder too, as on the start screen.
                keywords: [site.fileName, ...(site.folder === "" ? [] : [site.folder])],
                submenu,
                // The site open now: shown, but opening it again would only start the window over.
                ...availability(site.open ? reason("command.openRecent.isOpen") : undefined),
                run: () =>
                  openSiteWith(() => projectApi(project).openRecent(site.id), restart).then(
                    (message) => {
                      if (message === undefined) return;
                      toast.error(message);
                      // A site whose file has gone has left the list.
                      relist();
                    },
                  ),
              }),
            ),
            registry.register({
              id: COMMAND_IDS.clearRecent,
              label: t("command.clearRecent"),
              submenu,
              separated: true,
              // Only pinned sites left: nothing to clear.
              ...availability(anyUnpinned ? undefined : reason("command.clearRecent.pinnedOnly")),
              run: () => setConfirming(true),
            }),
          ]),
    );
    return removes.dispose;
  }, [registry, project, restart, latest, anyUnpinned]);

  const clear = async () => {
    setConfirming(false);
    await callMain(() => projectApi(project).clearRecent(), {
      context: "site.recent",
      failed: t("site.start.listFailed"),
    });
    if (changed === undefined) {
      // Clear has said if it failed, so a list that can't be read again keeps what it showed.
      setListed(
        (await callMain(() => projectApi(project).listRecent(), { context: "site.recent" })) ??
          listed ??
          [],
      );
    } else {
      changed();
    }
  };

  return (
    <AlertDialog open={confirming} onOpenChange={setConfirming}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("site.clearRecent.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("site.clearRecent.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("site.clearRecent.cancel")}</AlertDialogCancel>
          {/* Outside Undo: red (#1445). */}
          <AlertDialogAction variant="destructive" onClick={() => void clear()}>
            {t("site.clearRecent.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
