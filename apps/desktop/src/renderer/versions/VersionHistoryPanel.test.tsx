// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VersionSummary } from "../../shared/ipc/versions.js";
import { setFailureLog } from "../log.js";
import { registriesForTest } from "../testing/fixtures.js";
import { registerVersionHistoryPanel } from "./register-version-history-panel.js";
import { VersionHistoryPanel, type VersionHistoryPanelProps } from "./VersionHistoryPanel.js";
import { createVersionList } from "./version-list.js";

afterEach(() => {
  cleanup();
  setFailureLog(undefined);
});

const mine: VersionSummary = {
  id: "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
  name: "Before the new menu",
  reason: "manual",
  createdAt: "2026-11-06T10:05:00.000Z",
  thumbnailHash: "a".repeat(64),
  bytes: 524_288,
};
const daily: VersionSummary = {
  id: "9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b",
  name: "",
  reason: "daily",
  createdAt: "2026-11-06T08:30:00.000Z",
  bytes: 2048,
};

function draw(props: Partial<VersionHistoryPanelProps> = {}) {
  const actions = {
    preview: vi.fn(async () => true),
    restore: vi.fn(async () => true),
    republish: vi.fn(),
    remove: vi.fn(async () => true),
    openAsNewSite: vi.fn(async () => undefined),
    cleanUp: vi.fn(async () => true),
  };
  const onSave = vi.fn();
  render(
    <VersionHistoryPanel
      state={{ status: "ready", versions: [mine, daily], bytes: 2_516_582 }}
      actions={actions}
      onSave={onSave}
      locale="en-GB"
      {...props}
    />,
  );
  return { actions, onSave };
}

/** Opens version `name`'s menu and chooses `item`. */
async function choose(name: string, item: string) {
  await userEvent.click(
    screen.getByRole("button", { name: t("versionHistory.actions", { name }) }),
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}

describe("the Version History panel (4.6)", () => {
  it("lists the versions newest first, with their pictures, names, times and the space they use", () => {
    draw();

    const items = within(screen.getByRole("list", { name: t("versionHistory.list") })).getAllByRole(
      "listitem",
    );
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Before the new menu"),
      expect.stringContaining(t("versionHistory.reason.daily")),
    ]);
    // Webforge's own versions say so; the person's don't.
    expect(items[0]?.textContent).not.toContain(t("versionHistory.automatic"));
    expect(items[1]?.textContent).toContain(t("versionHistory.automatic"));
    expect(items[0]?.textContent).toContain("6 Nov 2026");
    expect(items[0]?.querySelector("img")?.getAttribute("src")).toBe(
      `webforge-media://original/${"a".repeat(64)}`,
    );
    expect(items[1]?.querySelector("img")).toBeNull();
    expect(screen.getByText(t("versionHistory.space", { size: "2.5 MB" }))).toBeTruthy();
  });

  it("asks before restoring a version, and restores it once the person agrees", async () => {
    const { actions } = draw();

    await choose("Before the new menu", t("versionHistory.restore"));
    const question = await screen.findByRole("alertdialog", {
      name: t("versionHistory.restore.title", { name: "Before the new menu" }),
    });
    expect(actions.restore).not.toHaveBeenCalled();
    await userEvent.click(
      within(question).getByRole("button", { name: t("versionHistory.restore.confirm") }),
    );

    expect(actions.restore).toHaveBeenCalledWith(mine);
  });

  it("logs, by its code, an action that failed, and is ready for the next (#990)", async () => {
    const failures = vi.fn(async () => undefined);
    setFailureLog(failures);
    const { actions } = draw();
    actions.restore.mockRejectedValueOnce(new Error("disk full"));

    await choose("Before the new menu", t("versionHistory.restore"));
    const question = await screen.findByRole("alertdialog");
    await userEvent.click(
      within(question).getByRole("button", { name: t("versionHistory.restore.confirm") }),
    );

    await vi.waitFor(() =>
      expect(failures).toHaveBeenCalledWith("versions.action", expect.any(String)),
    );
    expect(String(failures.mock.calls)).not.toContain("disk full");
  });

  it("deletes a version only once the person agrees", async () => {
    const { actions } = draw();

    await choose(t("versionHistory.reason.daily"), t("versionHistory.delete"));
    await userEvent.click(await screen.findByRole("button", { name: t("versionHistory.cancel") }));
    expect(actions.remove).not.toHaveBeenCalled();

    await choose(t("versionHistory.reason.daily"), t("versionHistory.delete"));
    await userEvent.click(
      await screen.findByRole("button", { name: t("versionHistory.delete.confirm") }),
    );
    expect(actions.remove).toHaveBeenCalledWith(daily);
  });

  it("opens a version as a new site, previews one, and saves one", async () => {
    const { actions, onSave } = draw();

    await choose("Before the new menu", t("versionHistory.preview"));
    expect(actions.preview).toHaveBeenCalledWith(mine);

    await choose("Before the new menu", t("versionHistory.openAsNewSite"));
    expect(actions.openAsNewSite).toHaveBeenCalledWith(mine);

    await userEvent.click(screen.getByRole("button", { name: t("versionHistory.save") }));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("says where and when each version was last published, and republishes one (4.6b)", async () => {
    const published: VersionSummary = {
      ...daily,
      published: { at: "2026-11-07T09:15:00.000Z", to: "Rosa's host" },
    };
    const gone: VersionSummary = { ...mine, published: { at: "2026-11-02T18:00:00.000Z" } };
    const { actions } = draw({
      state: { status: "ready", versions: [gone, published], bytes: 1 },
    });

    const items = within(screen.getByRole("list", { name: t("versionHistory.list") })).getAllByRole(
      "listitem",
    );
    expect(items[1]?.textContent).toContain("Published to “Rosa's host”, 7 Nov 2026, 09:15");
    // Its destination has been removed since: when, without where.
    expect(items[0]?.textContent).toContain("Published 2 Nov 2026, 18:00");
    expect(items[0]?.textContent).not.toContain("Published to");

    await choose(t("versionHistory.reason.daily"), t("versionHistory.republish"));
    expect(actions.republish).toHaveBeenCalledWith(published);
  });

  it("wraps a version's name, date and publish line, never cutting them (#1867)", () => {
    const long: VersionSummary = {
      ...mine,
      name: "Spring opening hours, with the long name a person might give a version",
      published: { at: "2026-11-07T09:15:00.000Z", to: "Rosa's host" },
    };
    draw({ state: { status: "ready", versions: [long, daily], bytes: 1 } });

    const list = screen.getByRole("list", { name: t("versionHistory.list") });
    for (const line of [
      within(list).getByText(long.name),
      within(list).getByText(/Published to “Rosa's host”/),
      within(list).getByText(new RegExp(t("versionHistory.automatic"))),
    ]) {
      // Nothing round it is drawn to cut (a test's page lays nothing out, so by its classes), and
      // it may break a long word.
      expect(line.closest(".truncate"), line.textContent ?? "").toBeNull();
      expect(line.closest(".break-words"), line.textContent ?? "").not.toBeNull();
      // With nothing cut, nothing needs a tooltip.
      expect(line.closest("[data-tooltip-text]"), line.textContent ?? "").toBeNull();
    }
  });

  it("shows the space the versions use with Clean up, which cleans up (P3)", async () => {
    const { actions } = draw();

    await userEvent.click(screen.getByRole("button", { name: t("versionHistory.cleanUp") }));

    expect(actions.cleanUp).toHaveBeenCalledOnce();
  });

  it("says when there are no versions yet, while they're found, and when they can't be", () => {
    draw({ state: { status: "ready", versions: [], bytes: 0 } });
    expect(screen.getByText(t("versionHistory.empty"))).toBeTruthy();
    cleanup();
    draw({ state: { status: "loading" } });
    expect(screen.getByRole("status").textContent).toBe(t("versionHistory.loading"));
    cleanup();
    draw({ state: { status: "failed" } });
    expect(screen.getByRole("status").textContent).toBe(t("versionHistory.loadFailed"));
  });

  it("is added beside Undo History, and lists the versions as it's shown", async () => {
    const { panels } = registriesForTest();
    const list = vi.fn(async () => ({ status: "ok" as const, versions: [mine], bytes: 100 }));
    const remove = registerVersionHistoryPanel(
      panels,
      createVersionList(list),
      {
        preview: vi.fn(),
        restore: vi.fn(),
        republish: vi.fn(),
        remove: vi.fn(),
        openAsNewSite: vi.fn(),
        cleanUp: vi.fn(),
      },
      vi.fn(),
    );

    const [panel] = panels.list();
    expect(panel).toMatchObject({
      id: "versionHistory",
      slot: "left.bottom",
      title: t("versionHistory.panelTitle"),
    });
    const Panel = panel?.component;
    if (Panel === undefined) throw new Error("no panel");
    render(<Panel />);
    expect(await screen.findByText("Before the new menu")).toBeTruthy();
    expect(list).toHaveBeenCalledOnce();
    remove();
    expect(panels.list()).toEqual([]);
  });
});
