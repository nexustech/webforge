import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { z } from "zod";
import type { StoreApi } from "zustand/vanilla";
import type { AppApi } from "../../shared/ipc/app.js";
import type { RecentSite } from "../../shared/ipc/project.js";
import { openThroughMain } from "../call-main.js";
import type { WindowContext } from "../editor/areas.js";
import { reportFailure } from "../log.js";

// Notices shown once the window has started over (#1740): a site just made, or opened from a ZIP,
// says where it's saved and what to do next. Making or opening a site reloads the window, so the
// notice is asked for before, and shown after. Only which notice is kept, in the window's own
// session storage, which ends with the window: never a name or a path, read from the open site
// instead. It waits while the tour's offer, or a step of it, is showing, so the person is asked
// one thing at a time. The notice after a crash (#1733) waits the same way, and the start screen
// shows it too: main says whether there was one, and is told only once the notice has shown, so a
// window that starts over first leaves it for the next.

/** The notices the window can be asked to show once it has started over. */
const STARTUP_NOTICES = ["siteCreated", "siteOpenedFromZip"] as const;

/** One of {@link STARTUP_NOTICES}. */
export type StartupNotice = (typeof STARTUP_NOTICES)[number];

/** Where the notice asked for is kept until the window has started over. */
const KEY = "webforge.startupNotice";

/** The window's session storage, or none where there's no window (tests, stories). */
function windowStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Asks for `notice` once the window has started over. A storage that fails asks for nothing. */
export function noticeAfterRestart(notice: StartupNotice, storage = windowStorage()): void {
  try {
    storage?.setItem(KEY, notice);
  } catch (error) {
    // silent: the site opens all the same, without its notice.
    reportFailure("site.startupNotice", error);
  }
}

/** The notice asked for before the window started over, once: it's cleared as it's read. */
export function takeStartupNotice(storage = windowStorage()): StartupNotice | undefined {
  try {
    const kept = storage?.getItem(KEY) ?? null;
    storage?.removeItem(KEY);
    return z.enum(STARTUP_NOTICES).safeParse(kept).data;
  } catch {
    return undefined;
  }
}

/** Runs `show` once `busy` is false: now, or as soon as it is. Gives a function that cancels it. */
export function whenNotBusy(busy: StoreApi<boolean>, show: () => void): () => void {
  if (!busy.getState()) {
    show();
    return () => undefined;
  }
  const stop = busy.subscribe((now) => {
    if (now) return;
    stop();
    show();
  });
  return stop;
}

/** What `notice` says of the open `site`: its title and its next step. */
export function startupNoticeText(
  notice: StartupNotice,
  site: Pick<RecentSite, "name" | "fileName" | "folder">,
): { readonly title: string; readonly description: string } {
  const file = site.fileName;
  const folder = site.folder;
  if (notice === "siteCreated") {
    return {
      title: t("site.notice.created.title"),
      description:
        folder === ""
          ? t("site.notice.created.descriptionNoFolder", { file })
          : t("site.notice.created.description", { file, folder }),
    };
  }
  return {
    title: t("site.notice.openedFromZip.title", { name: site.name }),
    description:
      folder === ""
        ? t("site.notice.openedFromZip.descriptionNoFolder", { file })
        : t("site.notice.openedFromZip.description", { file, folder }),
  };
}

/** Shows `notice` about the open `site`: a notice that says it worked and what to do next. */
export function showStartupNotice(
  notice: StartupNotice,
  site: Pick<RecentSite, "name" | "fileName" | "folder">,
): void {
  const { title, description } = startupNoticeText(notice, site);
  toast.success(title, { description });
}

/** What the notice after a crash needs of main (#1733). */
type CrashNoticeApi = Pick<AppApi, "hasCrashNotice" | "markCrashNoticeSeen" | "openCrashReports">;

/**
 * The notice after a crash (#1733): {appName} closed unexpectedly, the work was saved, and a report
 * was kept on this computer, with the folder's button. Nothing of the report is in it. It stays
 * until it's closed, so a person who looked away doesn't miss it, and there is only ever one. Once
 * it shows, main is told the person knows.
 */
export function showCrashNotice(
  app: Pick<CrashNoticeApi, "markCrashNoticeSeen" | "openCrashReports">,
): void {
  const notice = toast.info(t("storage.crash.message"), {
    id: "crashNotice",
    description: t("storage.crash.detail"),
    ...UNTIL_CLOSED,
    action: {
      label: t("storage.crash.openFolder"),
      onClick: (event) => {
        // Not closed by the click: a folder that didn't open can be tried again.
        event.preventDefault();
        void openThroughMain(() => app.openCrashReports(), {
          context: "storage.crashNotice",
          failed: t("diagnostics.status.folder-failed"),
        }).then((opened) => {
          if (opened) toast.dismiss(notice);
        });
      },
    },
  });
  // silent: the notice is showing; at worst it shows once more.
  app.markCrashNoticeSeen().catch((error: unknown) => reportFailure("storage.crashNotice", error));
}

/**
 * Asks main whether {appName} closed unexpectedly since the person was told, and if so shows the
 * notice through `when`: at once, or once the tour isn't showing. Until it shows, main keeps it.
 */
export function crashNoticeIfUnseen(
  app: CrashNoticeApi,
  when: (show: () => void) => void = (show) => show(),
): void {
  app
    .hasCrashNotice()
    .then((crashed) => {
      if (crashed) when(() => showCrashNotice(app));
    })
    // silent: main keeps the notice for the next window, and Help opens the reports.
    .catch((error: unknown) => reportFailure("storage.crashNotice", error));
}

/**
 * Shows the window's startup notices (#1740, #1733) once `tour` says the tour isn't showing.
 * Returns what cancels any still waiting.
 */
export function connectStartupNotices(api: WindowContext["api"], tour: StoreApi<boolean>) {
  const cancels: (() => void)[] = [];
  let stopped = false;
  const notice = takeStartupNotice();
  if (notice !== undefined) {
    const show = () => {
      void api.project
        .listRecent()
        .then((sites) => {
          const open = sites.find((site) => site.open);
          if (stopped || open === undefined) return;
          showStartupNotice(notice, open);
        })
        // silent: the site has opened, without its notice.
        .catch((error: unknown) => reportFailure("site.startupNotice", error));
    };
    cancels.push(whenNotBusy(tour, show));
  }
  crashNoticeIfUnseen(api.app, (show) => {
    if (!stopped) cancels.push(whenNotBusy(tour, show));
  });
  return () => {
    stopped = true;
    for (const cancel of cancels) cancel();
  };
}
