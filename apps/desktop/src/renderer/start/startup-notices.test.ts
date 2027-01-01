// @vitest-environment happy-dom
import { t } from "@webforge/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { RecentSite } from "../../shared/ipc/project.js";
import type { WindowContext } from "../editor/areas.js";
import { startupNoticesArea } from "./area.js";
import {
  crashNoticeIfUnseen,
  noticeAfterRestart,
  startupNoticeText,
  takeStartupNotice,
  whenNotBusy,
} from "./startup-notices.js";

// A notice once the window has started over with a site just made, or opened from a ZIP (#1740).

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(() => "crash"),
    dismiss: vi.fn(),
  }),
);
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast,
}));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

afterEach(() => sessionStorage.clear());

const SITE: RecentSite = {
  id: "0123456789abcdef0123456789abcdef",
  name: "Rosa's Bakery",
  fileName: "Rosa's Bakery.wforge",
  folder: "Documents",
  lastOpened: "2026-12-03T09:00:00.000Z",
  lastEdited: null,
  thumbnail: null,
  missing: false,
  pinned: false,
  open: true,
};

/** Main's side of the notice after a crash: whether one is `unseen`, until it's marked seen. */
function crashes(unseen: boolean) {
  const main = { unseen };
  return {
    main,
    hasCrashNotice: vi.fn(async () => main.unseen),
    markCrashNoticeSeen: vi.fn(async () => {
      main.unseen = false;
      return null;
    }),
    openCrashReports: vi.fn(async () => true),
  };
}

/**
 * The area registered with `sites` on the Recent list, the tour `showing` or not, and main's
 * side of the notice after a crash: `app`, or one with a crash unseen when `crashed`.
 */
function registered(
  sites: RecentSite[],
  showing = false,
  crashed: boolean | ReturnType<typeof crashes> = false,
) {
  const tour = createStore<boolean>(() => showing);
  const api = {
    project: { listRecent: vi.fn(async () => sites) },
    app: typeof crashed === "boolean" ? crashes(crashed) : crashed,
  };
  const dispose = startupNoticesArea.register({
    api,
    use: () => tour,
  } as unknown as WindowContext);
  return { api, tour, dispose };
}

describe("the notice asked for before the window started over (#1740)", () => {
  it("is kept by its kind alone, and read once", () => {
    noticeAfterRestart("siteCreated");

    // Only the word: no name, no path.
    expect(sessionStorage.getItem("webforge.startupNotice")).toBe("siteCreated");
    expect(takeStartupNotice()).toBe("siteCreated");
    expect(takeStartupNotice()).toBeUndefined();
  });

  it("ignores a kind it doesn't know, and clears it", () => {
    sessionStorage.setItem("webforge.startupNotice", "somethingElse");

    expect(takeStartupNotice()).toBeUndefined();
    expect(sessionStorage.getItem("webforge.startupNotice")).toBeNull();
  });

  it("says where a new site is saved and what to do next", () => {
    expect(startupNoticeText("siteCreated", SITE)).toEqual({
      title: "Your site is ready",
      description:
        "Saved as “Rosa's Bakery.wforge” in Documents. When it's ready to go online, choose Publish.",
    });
    expect(startupNoticeText("siteOpenedFromZip", SITE)).toEqual({
      title: "Opened “Rosa's Bakery” from the ZIP",
      description:
        "Saved as “Rosa's Bakery.wforge” in Documents, apart from the ZIP. Change it here, then Publish or Export it.",
    });
    // A file at the top of a drive has no folder's name to give.
    expect(startupNoticeText("siteCreated", { ...SITE, folder: "" }).description).toBe(
      "Saved as “Rosa's Bakery.wforge”. When it's ready to go online, choose Publish.",
    );
  });

  it("is shown for the site open, once the window has started over", async () => {
    noticeAfterRestart("siteCreated");
    registered([{ ...SITE, id: "f".repeat(32), name: "Other", open: false }, SITE]);

    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Your site is ready", {
        description: startupNoticeText("siteCreated", SITE).description,
      }),
    );
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it("waits while the tour's offer shows, and comes once it's answered", async () => {
    noticeAfterRestart("siteCreated");
    const { api, tour } = registered([SITE], true);

    await Promise.resolve();
    expect(api.project.listRecent).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    tour.setState(false, true);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  });

  it("shows nothing when none was asked for, or the window closes first", async () => {
    registered([SITE]);
    noticeAfterRestart("siteOpenedFromZip");
    const { dispose, tour } = registered([SITE], true);
    dispose();
    tour.setState(false, true);

    await Promise.resolve();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the notice after a crash (#1733)", () => {
  /** The notice's options, as the toast was given them. */
  const shown = () => toast.info.mock.calls[0] as unknown as [string, Record<string, unknown>];
  /** Presses the notice's button; the click. */
  const press = (options: Record<string, unknown>) => {
    const click = { preventDefault: vi.fn() };
    (options.action as { onClick: (event: typeof click) => void }).onClick(click);
    return click;
  };

  it("says {appName} closed and what to check, stays until closed, and offers the folder", async () => {
    const { api } = registered([SITE], false, true);

    await vi.waitFor(() => expect(toast.info).toHaveBeenCalledOnce());
    const [title, options] = shown();
    expect(title).toBe(
      "Webforge closed unexpectedly. Check that your latest changes are in your site.",
    );
    expect(options).toMatchObject({
      description:
        "A crash report was saved on this computer. It contains no site content or personal details, and nothing was sent anywhere.",
      duration: Number.POSITIVE_INFINITY,
      closeButton: true,
      action: { label: "Open Crash Reports Folder" },
    });
    const click = press(options);
    expect(api.app.openCrashReports).toHaveBeenCalledOnce();
    // Closed once the folder is open, not by the click.
    expect(click.preventDefault).toHaveBeenCalledOnce();
    expect(toast.dismiss).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith("crash"));
    // Told once it has shown.
    expect(api.app.markCrashNoticeSeen).toHaveBeenCalledOnce();
  });

  it.each([
    ["the call failed", () => Promise.reject(new Error("gone"))],
    ["main answered that it didn't open", () => Promise.resolve(false)],
  ])("says so when the folder couldn't be opened, and stays: %s (#3138)", async (_, answer) => {
    const { api } = registered([SITE], false, true);
    api.app.openCrashReports.mockImplementationOnce(answer);
    await vi.waitFor(() => expect(toast.info).toHaveBeenCalledOnce());

    press(shown()[1]);

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(t("diagnostics.status.folder-failed")),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toast.dismiss).not.toHaveBeenCalled();
  });

  it("waits while the tour's offer shows, and comes once it's answered", async () => {
    const { api, tour } = registered([SITE], true, true);

    await vi.waitFor(() => expect(api.app.hasCrashNotice).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(toast.info).not.toHaveBeenCalled();
    expect(api.app.markCrashNoticeSeen).not.toHaveBeenCalled();

    tour.setState(false, true);
    expect(toast.info).toHaveBeenCalledOnce();
    expect(api.app.markCrashNoticeSeen).toHaveBeenCalledOnce();
  });

  it("is kept for the next window when this one starts over before the tour ends", async () => {
    const main = crashes(true);
    const first = registered([SITE], true, main);
    await vi.waitFor(() => expect(main.hasCrashNotice).toHaveBeenCalledOnce());
    // A site opened from Recent, or from the tour's offer: the window starts over.
    first.dispose();
    first.tour.setState(false, true);
    await Promise.resolve();
    expect(toast.info).not.toHaveBeenCalled();
    expect(main.main.unseen).toBe(true);

    registered([SITE], false, main);

    await vi.waitFor(() => expect(toast.info).toHaveBeenCalledOnce());
    expect(main.main.unseen).toBe(false);
  });

  it("shows nothing without a crash, or when the window closes first", async () => {
    const calm = registered([SITE]);
    await vi.waitFor(() => expect(calm.api.app.hasCrashNotice).toHaveBeenCalledOnce());

    const { dispose, tour } = registered([SITE], true, true);
    dispose();
    tour.setState(false, true);

    await Promise.resolve();
    await Promise.resolve();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("shows at once where there's nothing to wait for, as on the start screen", async () => {
    const app = crashes(true);

    crashNoticeIfUnseen(app);

    await vi.waitFor(() => expect(toast.info).toHaveBeenCalledOnce());
    expect(app.markCrashNoticeSeen).toHaveBeenCalledOnce();
  });
});

describe("whenNotBusy", () => {
  it("runs at once when not busy, or once it stops being busy, and once only", () => {
    const show = vi.fn();
    const busy = createStore<boolean>(() => true);
    whenNotBusy(busy, show);
    expect(show).not.toHaveBeenCalled();
    busy.setState(false, true);
    busy.setState(true, true);
    busy.setState(false, true);
    expect(show).toHaveBeenCalledOnce();

    const now = vi.fn();
    whenNotBusy(
      createStore<boolean>(() => false),
      now,
    );
    expect(now).toHaveBeenCalledOnce();
  });
});
