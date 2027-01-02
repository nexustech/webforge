// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LOADING_DELAY_MS, optionalLabel, toast } from "@webforge/editor-ui";
import { formatFileSize, t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VersionSummary } from "../../shared/ipc/versions.js";
import { setFailureLog } from "../log.js";
import { askFirstForTest, preferencesForTest, registriesForTest } from "../testing/fixtures.js";
import { registerVersionHistoryPanel } from "./register-version-history-panel.js";
import { VersionHistoryPanel, type VersionHistoryPanelProps } from "./VersionHistoryPanel.js";
import { createVersionList } from "./version-list.js";

afterEach(() => {
  cleanup();
  setFailureLog(undefined);
  vi.useRealTimers();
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
    rename: vi.fn(async (): Promise<string | undefined> => undefined),
    keep: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    openAsNewSite: vi.fn(async () => undefined),
    cleanUp: vi.fn(async () => true),
  };
  const onSave = vi.fn();
  const onDismissCleanUp = vi.fn();
  const shown = (more: Partial<VersionHistoryPanelProps> = {}) => (
    <VersionHistoryPanel
      state={{ status: "ready", value: { versions: [mine, daily], bytes: 2_516_582 } }}
      actions={actions}
      onSave={onSave}
      onDismissCleanUp={onDismissCleanUp}
      askFirst={askFirstForTest()}
      locale="en-GB"
      {...props}
      {...more}
    />
  );
  const { rerender } = render(shown());
  /** Draws the same panel again with `more` changed, as its area would. */
  const redraw = (more: Partial<VersionHistoryPanelProps>) => rerender(shown(more));
  return { actions, onSave, onDismissCleanUp, redraw };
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

  it("suggests Clean Up with what it would give back, and stops when told to (#2247)", async () => {
    const { onDismissCleanUp } = draw({
      state: {
        status: "ready",
        value: { versions: [mine, daily], bytes: 2_516_582, cleanUpFrees: 12_582_912 },
      },
    });

    expect(
      screen.getByText(t("versionHistory.cleanUpSuggested", { size: formatFileSize(12_582_912) })),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: t("versionHistory.cleanUpSuggestedDismiss") }),
    );
    expect(onDismissCleanUp).toHaveBeenCalledOnce();
  });

  it("suggests nothing when Clean Up wouldn't give enough back", () => {
    draw();
    expect(
      screen.queryByRole("button", { name: t("versionHistory.cleanUpSuggestedDismiss") }),
    ).toBeNull();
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

  describe("with Ask before changes\u2026 (#2543)", () => {
    it("off, restores a version at once from Restore, with no \u2026 (T8)", async () => {
      const { actions } = draw({ askFirst: askFirstForTest({ askFirst: false }) });

      await choose("Before the new menu", t("versionHistory.restoreAtOnce"));

      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(actions.restore).toHaveBeenCalledExactlyOnceWith(mine, { unasked: true });
    });

    it("off, still asks before deleting a version, which Undo can't bring back", async () => {
      const { actions } = draw({ askFirst: askFirstForTest({ askFirst: false }) });

      await choose(t("versionHistory.reason.daily"), t("versionHistory.delete"));

      const question = await screen.findByRole("alertdialog");
      expect(within(question).queryByRole("checkbox")).toBeNull();
      expect(actions.remove).not.toHaveBeenCalled();
    });

    it("offers Don't ask me again in Restore's question only, never in Delete's", async () => {
      const preferences = preferencesForTest();
      const { actions } = draw({ askFirst: askFirstForTest({ preferences }) });

      await choose(t("versionHistory.reason.daily"), t("versionHistory.delete"));
      const deleting = await screen.findByRole("alertdialog");
      expect(within(deleting).queryByRole("checkbox")).toBeNull();
      await userEvent.click(
        within(deleting).getByRole("button", { name: t("versionHistory.cancel") }),
      );

      await choose("Before the new menu", t("versionHistory.restore"));
      const restoring = await screen.findByRole("alertdialog");
      await userEvent.click(
        within(restoring).getByRole("checkbox", { name: t("confirm.dontAskAgain") }),
      );
      await userEvent.click(
        within(restoring).getByRole("button", { name: t("versionHistory.restore.confirm") }),
      );

      expect(actions.restore).toHaveBeenCalledExactlyOnceWith(mine);
      expect(preferences.getState().preferences.askFirst).toBe(false);
    });
  });

  it("says an action failed, logs it by its code, and is ready for the next (#990, #3138)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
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
    expect(said).toHaveBeenCalledExactlyOnceWith(t("action.failed"));
    said.mockRestore();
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
      state: { status: "ready", value: { versions: [gone, published], bytes: 1 } },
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
    draw({ state: { status: "ready", value: { versions: [long, daily], bytes: 1 } } });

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

  it("renames a version, saying what an empty name puts back (#1484)", async () => {
    const before: VersionSummary = {
      ...daily,
      name: "Before deleting 3 pages",
      reason: "before-site-wide",
      renamed: "The old menu",
    };
    const { actions } = draw({
      state: { status: "ready", value: { versions: [before], bytes: 1 } },
    });

    await choose("The old menu", t("versionHistory.rename"));
    const dialog = await screen.findByRole("dialog", { name: t("versionHistory.rename.title") });
    const field = within(dialog).getByRole("textbox", {
      name: optionalLabel(t("versionHistory.rename.name")),
    });
    expect((field as HTMLInputElement).value).toBe("The old menu");
    expect(
      within(dialog).getByText(
        t("versionHistory.rename.emptyHint", { name: "Before deleting 3 pages" }),
      ),
    ).toBeTruthy();

    await userEvent.clear(field);
    expect(
      await within(dialog).findByText(
        t("versionHistory.rename.empty", { name: "Before deleting 3 pages" }),
      ),
    ).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: t("versionHistory.rename.confirm") }),
    );

    expect(actions.rename).toHaveBeenCalledWith(before, "");
    await waitFor(() => expect(dialog.dataset.state).not.toBe("open"));
  });

  it("keeps Rename open, the name still typed, when main couldn't rename it (#3162)", async () => {
    const { actions } = draw();
    actions.rename.mockResolvedValueOnce(t("versionHistory.updateFailed"));
    await choose(mine.name, t("versionHistory.rename"));
    const dialog = await screen.findByRole("dialog", { name: t("versionHistory.rename.title") });
    const field = within(dialog).getByRole<HTMLInputElement>("textbox");
    await userEvent.clear(field);
    await userEvent.type(field, "Spring menu{Enter}");

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      t("versionHistory.updateFailed"),
    );
    expect(field.value).toBe("Spring menu");
    // Tried again, it's renamed, and the dialog closes.
    await userEvent.click(
      within(dialog).getByRole("button", { name: t("versionHistory.rename.confirm") }),
    );
    expect(actions.rename).toHaveBeenLastCalledWith(mine, "Spring menu");
    await waitFor(() => expect(dialog.dataset.state).not.toBe("open"));
  });

  it("says what an empty name puts back only once that would change the name (#1484)", async () => {
    draw({ state: { status: "ready", value: { versions: [daily], bytes: 1 } } });
    const saved = t("versionHistory.reason.daily");

    await choose(saved, t("versionHistory.rename"));
    const dialog = await screen.findByRole("dialog", { name: t("versionHistory.rename.title") });
    const hint = t("versionHistory.rename.emptyHint", { name: saved });
    expect(within(dialog).queryByText(hint)).toBeNull();

    await userEvent.type(
      within(dialog).getByRole("textbox", {
        name: optionalLabel(t("versionHistory.rename.name")),
      }),
      " opening",
    );
    expect(await within(dialog).findByText(hint)).toBeTruthy();
  });

  it("keeps a version Webforge saved, marks it kept, and offers to stop (#1494)", async () => {
    const kept: VersionSummary = { ...daily, keptBy: "person" };
    const live: VersionSummary = {
      ...daily,
      id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      name: "",
      reason: "on-publish",
      keptBy: "live-site",
      published: { at: "2026-11-06T16:20:00.000Z", to: "Live" },
    };
    const { actions } = draw({
      state: { status: "ready", value: { versions: [mine, kept, live], bytes: 1 } },
    });

    const items = within(screen.getByRole("list", { name: t("versionHistory.list") })).getAllByRole(
      "listitem",
    );
    expect(items[1]?.textContent).toContain(t("versionHistory.kept"));
    expect(items[2]?.textContent).not.toContain(t("versionHistory.kept"));

    await choose(t("versionHistory.reason.daily"), t("versionHistory.stopKeeping"));
    expect(actions.keep).toHaveBeenCalledWith(kept, false);

    // The person's own and the live site's are kept anyway: their menus don't offer it.
    for (const name of ["Before the new menu", t("versionHistory.reason.onPublish")]) {
      await userEvent.click(
        screen.getByRole("button", { name: t("versionHistory.actions", { name }) }),
      );
      const menu = await screen.findByRole("menu");
      expect(within(menu).getByRole("menuitem", { name: t("versionHistory.rename") })).toBeTruthy();
      expect(within(menu).queryByRole("menuitem", { name: t("versionHistory.keep") })).toBeNull();
      await userEvent.keyboard("{Escape}");
    }
  });

  it("keeps a version Webforge saved that isn't kept yet", async () => {
    const { actions } = draw();
    await choose(t("versionHistory.reason.daily"), t("versionHistory.keep"));
    expect(actions.keep).toHaveBeenCalledWith(daily, true);
  });

  it("shows the space the versions use with Clean up, which cleans up (P3)", async () => {
    const { actions } = draw();

    await userEvent.click(screen.getByRole("button", { name: t("versionHistory.cleanUp") }));

    expect(actions.cleanUp).toHaveBeenCalledOnce();
  });

  it("says they can't be found in a status already there, so it's read out (#2009)", () => {
    const { redraw } = draw({ state: { status: "loading" } });
    const waiting = screen.getAllByRole("status");
    redraw({ state: { status: "failed" } });
    expect(waiting).toContain(screen.getByText(t("versionHistory.loadFailed")));
  });

  it("says when there are no versions yet, while they're found, and when they can't be", async () => {
    draw({ state: { status: "ready", value: { versions: [], bytes: 0 } } });
    expect(screen.getByText(t("versionHistory.empty"))).toBeTruthy();
    cleanup();
    // Said once the finding has taken a second, as every loading line is (#2009).
    vi.useFakeTimers();
    draw({ state: { status: "loading" } });
    expect(screen.queryByText(t("versionHistory.loading"))).toBeNull();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByText(t("versionHistory.loading"))).toBeTruthy();
    vi.useRealTimers();
    cleanup();
    draw({ state: { status: "failed" } });
    expect(screen.getByText(t("versionHistory.loadFailed")).getAttribute("role")).toBe("status");
    expect(screen.queryByText(t("versionHistory.loading"))).toBeNull();
  });

  it("is added beside Undo History, and lists the versions as it's shown", async () => {
    const { panels } = registriesForTest();
    const list = vi.fn(async () => ({ status: "ok" as const, versions: [mine], bytes: 100 }));
    const remove = registerVersionHistoryPanel(panels, {
      list: createVersionList(list),
      actions: {
        preview: vi.fn(),
        restore: vi.fn(),
        republish: vi.fn(),
        rename: vi.fn(),
        keep: vi.fn(),
        remove: vi.fn(),
        openAsNewSite: vi.fn(),
        cleanUp: vi.fn(),
      },
      onSave: vi.fn(),
      askFirst: askFirstForTest(),
    });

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
