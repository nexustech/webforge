// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { RecentSite } from "../../shared/ipc/project.js";
import type { WindowContext } from "../editor/areas.js";
import {
  noticeAfterRestart,
  startupNoticesArea,
  startupNoticeText,
  takeStartupNotice,
  whenNotBusy,
} from "./startup-notices.js";

// A notice once the window has started over with a site just made, or opened from a ZIP (#1740).

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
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

/** The area registered with `sites` on the Recent list and the tour `showing` or not. */
function registered(sites: RecentSite[], showing = false) {
  const tour = createStore<boolean>(() => showing);
  const api = { project: { listRecent: vi.fn(async () => sites) } };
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
        "Saved as Rosa's Bakery.wforge in Documents. When it's ready to go online, choose Publish.",
    });
    expect(startupNoticeText("siteOpenedFromZip", SITE)).toEqual({
      title: "Opened Rosa's Bakery from the ZIP",
      description:
        "Saved as Rosa's Bakery.wforge in Documents, apart from the ZIP. Change it here, then Publish or Export it.",
    });
    // A file at the top of a drive has no folder's name to give.
    expect(startupNoticeText("siteCreated", { ...SITE, folder: "" }).description).toBe(
      "Saved as Rosa's Bakery.wforge. When it's ready to go online, choose Publish.",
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
