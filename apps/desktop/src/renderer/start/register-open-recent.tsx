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
import type { ProjectApi, RecentSite } from "../../shared/ipc/project.js";
import { callMain } from "../call-main.js";
import { disposers } from "../editor/disposers.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import type { WindowDialogRegistry } from "../shell/window-dialogs.js";
import { openSiteWith } from "./open-site.js";
import type { RecentList } from "./recent-list.js";

/** How many sites File › Open Recent lists (PF-1). */
const OPEN_RECENT_MAX = 5;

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

/** What File › Open Recent works with. */
type OpenRecentContext = {
  readonly commands: Pick<CommandRegistry, "register">;
  readonly windowDialogs: Pick<WindowDialogRegistry, "register">;
  /** Opens and clears the recent sites. */
  readonly project: Pick<ProjectApi, "openRecent" | "clearRecent">;
  /** The window's recent sites, which the start screen's Recent list shows too. */
  readonly recentSites: RecentList;
  /** Starts the window over with the site opened. */
  readonly startOver: () => void;
};

/**
 * File › Open Recent's submenu (3.18, PF-1): the {@link OPEN_RECENT_MAX} most recently opened
 * sites, pinned or not, then Clear Recent, which asks first and keeps the pinned ones; with none,
 * a disabled No recent sites. The site open now is shown off. Open Recent itself is registered by
 * the site commands, after Open Site…; the command box lists each site as "Open Recent: ‹name›"
 * (F-ED-26). A site opens as the start screen's Recent list opens it: main saves the open site
 * first, and a file that has gone is taken off the list, with the start screen's message as a
 * toast. The renderer knows a site by its id only, never its path. Reads the list as it's
 * registered, and registers its items again as the list changes (#2008). Returns what removes it.
 */
export function registerOpenRecent({
  commands,
  windowDialogs,
  project,
  recentSites,
  startOver,
}: OpenRecentContext): () => void {
  const confirming = createDialogRequest();
  const submenu = COMMAND_IDS.openRecent;

  /** The submenu's items for `sites`, registered; returns what removes them. */
  const registerItems = (sites: readonly RecentSite[] | undefined) => {
    // Most recently opened first, pinned or not (the start screen lists the pinned first).
    const latest = [...(sites ?? [])]
      .sort((a, b) => b.lastOpened.localeCompare(a.lastOpened))
      .slice(0, OPEN_RECENT_MAX);
    const anyUnpinned = sites?.some((site) => !site.pinned) ?? false;
    if (latest.length === 0) {
      return commands.register({
        id: COMMAND_IDS.noRecent,
        label: t("command.noRecent"),
        submenu,
        ...availability(reason("command.noRecent.reason")),
        run: () => undefined,
      });
    }
    return disposers(
      ...latest.map((site) =>
        commands.register({
          id: `${COMMAND_IDS.openRecent}.${site.id}`,
          label: labelOf(site, latest),
          paletteLabel: t("command.openRecent.palette", { name: labelOf(site, latest) }),
          // Found by its file and folder too, as on the start screen.
          keywords: [site.fileName, ...(site.folder === "" ? [] : [site.folder])],
          submenu,
          // The site open now: shown, but opening it again would only start the window over.
          ...availability(site.open ? reason("command.openRecent.isOpen") : undefined),
          run: () =>
            openSiteWith(() => project.openRecent(site.id), startOver).then((message) => {
              if (message === undefined) return;
              toast.error(message);
              // A site whose file has gone has left the list.
              void recentSites.relist();
            }),
        }),
      ),
      commands.register({
        id: COMMAND_IDS.clearRecent,
        label: t("command.clearRecent"),
        submenu,
        separated: true,
        // Only pinned sites left: nothing to clear.
        ...availability(anyUnpinned ? undefined : reason("command.clearRecent.pinnedOnly")),
        run: () => confirming.open(),
      }),
    ).dispose;
  };

  const clear = async () => {
    confirming.close();
    await callMain(() => project.clearRecent(), {
      context: "site.recent",
      failed: t("site.start.listFailed"),
    });
    await recentSites.relist();
  };

  function ClearRecent() {
    const open = confirming.useOpen() !== null;
    return (
      <AlertDialog
        open={open}
        onOpenChange={(next) => (next ? confirming.open() : confirming.close())}
      >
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

  let removeItems = registerItems(recentSites.sites.getState());
  const stopFollowing = recentSites.sites.subscribe((sites) => {
    removeItems();
    removeItems = registerItems(sites);
  });
  void recentSites.relist();
  return disposers(
    windowDialogs.register({ id: "clearRecent", component: ClearRecent, close: confirming.close }),
    stopFollowing,
    () => removeItems(),
  ).dispose;
}
