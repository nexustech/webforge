// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { newId } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VersionSummary } from "../../shared/ipc/versions.js";
import { starterSite } from "../../shared/starter-site.js";
import type { WindowContext } from "../editor/areas.js";
import { createPublishRequests } from "../editor/publish-requests.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { AskingFirst, Publishing, SiteWide, VersionHistory } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createSiteWideConfirm } from "../shell/confirm-site-wide.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { siteSession } from "../storage/index.js";
import { askFirstForTest, registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { servicesForTest } from "../testing/services.js";
import { versionHistoryArea } from "./area.js";
import { PICTURE_DELAY_MS } from "./version-pictures.js";

afterEach(cleanup);

const saved: VersionSummary = {
  id: "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
  name: "Before the new menu",
  reason: "manual",
  createdAt: "2026-11-06T10:05:00.000Z",
  bytes: 1024,
};

function setUp() {
  const registries = registriesForTest();
  const windowDialogs = createWindowDialogs();
  const settings = createSettingsRegistry();
  const siteWide = createSiteWideConfirm({ askFirst: () => true });
  // The starter site with an About page, which versions are saved of.
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const about = newId("page");
  site.pages[about] = { ...structuredClone(home), id: about, slug: "about", title: "About" };
  site.pageOrder = [...site.pageOrder, about];
  const session = sessionWith(site);
  // Main's word that a version was saved (#1561), as the area listens for it.
  const savedListeners = new Set<(sessionId: string, id: string) => void>();
  const tellSaved = (sessionId: string, id: string) => {
    for (const listener of savedListeners) listener(sessionId, id);
  };
  const api = fakePreloadApi({
    preview: { openVersion: vi.fn() } as never,
    versions: {
      list: vi.fn(async () => ({ status: "ok" as const, versions: [], bytes: 0 })),
      save: vi.fn(async () => ({ status: "saved" as const, version: saved })),
      delete: vi.fn(),
      readSite: vi.fn(async () => ({ status: "ok" as const, site })),
      addPicture: vi.fn(async () => ({ status: "added" as const })),
      onSaved: vi.fn((listener: (sessionId: string, id: string) => void) => {
        savedListeners.add(listener);
        return () => savedListeners.delete(listener);
      }),
      openAsNewSite: vi.fn(),
      cleanUp: vi.fn(),
    },
  });
  const publishing = createPublishRequests();
  // Only what the area uses of the window's context.
  const base = {
    ...registries,
    api,
    session,
    windowDialogs,
    settings,
    ...servicesForTest([Publishing, publishing]),
  } as unknown as WindowContext;
  // Its list and actions, made as the window makes the service it provides (5.36).
  const versionHistory = versionHistoryArea.provides
    ?.find((provision) => provision.service === VersionHistory)
    ?.make(base);
  const context = {
    ...base,
    ...servicesForTest(
      [Publishing, publishing],
      [VersionHistory, versionHistory],
      [SiteWide, siteWide],
      [AskingFirst, askFirstForTest()],
    ),
  } as unknown as WindowContext;
  const remove = versionHistoryArea.register(context);
  render(<WindowDialogs registry={windowDialogs} />);
  return { registries, settings, siteWide, api, remove, publishing, tellSaved, session, about };
}

describe("versionHistoryArea (4.6)", () => {
  it("registers File → Save Version…, which asks for the version's name and saves it", async () => {
    const { registries, api } = setUp();
    expect(registries.commands.get(COMMAND_IDS.saveVersion)).toMatchObject({
      label: t("versionHistory.save"),
      menu: "file",
    });

    act(() => {
      registries.commands.run(COMMAND_IDS.saveVersion);
    });
    const user = userEvent.setup({ delay: null });
    await user.type(
      await screen.findByLabelText(t("versionHistory.saveDialog.name")),
      "Before the new menu",
    );
    await user.click(screen.getByRole("button", { name: t("versionHistory.saveDialog.confirm") }));

    await vi.waitFor(() =>
      expect(api.versions.save).toHaveBeenCalledWith(expect.any(String), {
        name: "Before the new menu",
        reason: "manual",
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens Version History from Site › Version History and the command box (#1165)", () => {
    const { registries } = setUp();
    const shown = vi.fn();
    registries.panels.onShow(shown);

    expect(registries.commands.get(COMMAND_IDS.versionHistory)).toMatchObject({
      label: t("versionHistory.panelTitle"),
      menu: "site",
    });
    registries.commands.run(COMMAND_IDS.versionHistory);

    expect(shown).toHaveBeenCalledWith("versionHistory");
  });

  it("adds the panel beside Undo History, and saves a version before a confirmed change to every page", async () => {
    const { registries, siteWide, api } = setUp();
    expect(registries.panels.list()).toEqual([
      expect.objectContaining({ id: "versionHistory", slot: "left.bottom" }),
    ]);

    const answer = siteWide.confirmSiteWide({
      action: "Delete page 'About'?",
      confirm: "Delete Page",
      destructive: false,
      affectedPages: 3,
      skippable: false,
    });
    siteWide.answer(true);

    await expect(answer).resolves.toBe(true);
    expect(api.versions.save).toHaveBeenCalledWith(expect.any(String), {
      name: t("versionHistory.beforeAction", { action: "Delete Page" }),
      reason: "before-site-wide",
    });
  });

  it("adds Versions kept to the app's Settings, saved as the person's preference", () => {
    const { settings, registries } = setUp();
    const part = settings.list().find((entry) => entry.id === "versions");
    expect(part).toMatchObject({ heading: "app" });

    const opened = part?.open();
    if (opened === undefined) throw new Error("no Version History part");
    opened.save({ versionsKept: 50 });

    expect(registries.preferences.getState().preferences.versionsKept).toBe(50);
  });

  it("lists the versions again once a publish goes live, to show where each went (4.6b)", () => {
    const { api, publishing } = setUp();
    publishing.published();
    expect(api.versions.list).toHaveBeenCalledOnce();
  });

  it("gives each version saved in this opening its picture a moment later, and none of another's (#1561)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { api, tellSaved } = setUp();
      tellSaved("9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d", saved.id);
      tellSaved(siteSession(), saved.id);
      expect(api.versions.readSite).not.toHaveBeenCalled();
      vi.advanceTimersByTime(PICTURE_DELAY_MS);
      expect(api.versions.readSite).toHaveBeenCalledOnce();
      expect(api.versions.readSite).toHaveBeenCalledWith(siteSession(), saved.id);
    } finally {
      vi.useRealTimers();
    }
  });

  it("pictures the page shown as the version was saved, though another is shown by then (#1561)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { api, tellSaved, session, about } = setUp();
      session.showPage(about);
      tellSaved(siteSession(), saved.id);
      session.showPage(session.history.document.getState().homePageId);
      await vi.advanceTimersByTimeAsync(PICTURE_DELAY_MS);
      await vi.waitFor(() => expect(api.versions.addPicture).toHaveBeenCalledOnce());
      expect(vi.mocked(api.versions.addPicture).mock.calls[0]?.[3]).toBe("about.html");
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes all it added, and the hook too", async () => {
    const { registries, settings, siteWide, api, remove, publishing, tellSaved } = setUp();
    remove();
    publishing.published();
    expect(api.versions.list).not.toHaveBeenCalled();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      tellSaved(siteSession(), saved.id);
      vi.advanceTimersByTime(PICTURE_DELAY_MS);
      expect(api.versions.readSite).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }

    expect(registries.commands.get(COMMAND_IDS.saveVersion)).toBeUndefined();
    expect(registries.panels.list()).toEqual([]);
    expect(settings.list()).toEqual([]);
    const answer = siteWide.confirmSiteWide({
      action: "Delete page 'About'?",
      confirm: "Delete Page",
      destructive: false,
      affectedPages: 3,
      skippable: false,
    });
    siteWide.answer(true);
    await answer;
    expect(api.versions.save).not.toHaveBeenCalled();
  });
});
