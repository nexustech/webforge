import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { z } from "zod";
import type { StoreApi } from "zustand/vanilla";
import type { RecentSite } from "../../shared/ipc/project.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { TourShowing } from "../editor/window-services.js";
import { reportFailure } from "../log.js";

// Notices shown once the window has started over (#1740): a site just made, or opened from a ZIP,
// says where it's saved and what to do next. Making or opening a site reloads the window, so the
// notice is asked for before, and shown after. Only which notice is kept, in the window's own
// session storage, which ends with the window: never a name or a path, read from the open site
// instead. It waits while the tour's offer, or a step of it, is showing, so the person is asked
// one thing at a time. #1733's notice after a crash comes this way too.

/** The notices the window can be asked to show once it has started over. */
export const STARTUP_NOTICES = ["siteCreated", "siteOpenedFromZip"] as const;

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

/**
 * The notice asked for before the window started over, if any (#1740): shown once the tour isn't,
 * about the site the Recent list has open.
 */
export const startupNoticesArea: Area<WindowContext> = {
  id: "startupNotices",
  uses: [TourShowing],
  register: ({ api, use }) => {
    const notice = takeStartupNotice();
    if (notice === undefined) return () => undefined;
    let stopped = false;
    const show = () => {
      void api.project
        .listRecent()
        .then((sites) => {
          const open = sites.find((site) => site.open);
          if (stopped || open === undefined) return;
          showStartupNotice(notice, open);
        })
        .catch((error: unknown) => reportFailure("site.startupNotice", error));
    };
    const cancel = whenNotBusy(use(TourShowing), show);
    return () => {
      stopped = true;
      cancel();
    };
  },
};
