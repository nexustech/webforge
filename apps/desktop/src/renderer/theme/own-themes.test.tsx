// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { DEFAULT_THEME, themeIdSchema } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KeepOutcome, OwnTheme, OwnThemesListed, ThemesApi } from "../../shared/ipc/themes.js";
import { createOwnThemes } from "../editor/own-themes.js";
import { presetName } from "../shell/theme-names.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { sessionWith } from "../testing/fixtures.js";
import { themeAsksForTest } from "../testing/theme-fixtures.js";
import { OwnThemesUnread } from "./OwnThemesUnread.js";
import { ownThemeList } from "./own-themes-list.js";
import { registerOwnThemes } from "./register-own-themes.js";
import { setPaletteColor, switchPreset } from "./theme-edits.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** One of the person's own themes, `name`d, with id `theme000000000<n>`. */
const own = (n: number | string, name: string): OwnTheme => ({
  ...structuredClone(DEFAULT_THEME),
  own: { id: themeIdSchema.parse(`theme000000000${n}`), name },
});

/** `window.webforge.themes` as a fake that lists `listed`. */
function fakeApi(listed: OwnTheme[] = []) {
  return {
    list: vi.fn(() => Promise.resolve<OwnThemesListed>({ themes: listed, damaged: false })),
    keep: vi.fn((_theme: OwnTheme, _closing: boolean) => Promise.resolve<KeepOutcome>("kept")),
    remove: vi.fn((_id: string) => Promise.resolve(null)),
  } satisfies ThemesApi;
}

const names = (themes: readonly OwnTheme[]) => themes.map((each) => each.own.name);

describe("My themes (2.23)", () => {
  it("lists, keeps and removes the person's own themes, most recent first", async () => {
    const api = fakeApi([own(1, "Bakery"), own(2, "Shop")]);
    const themes = createOwnThemes(() => api, { notify: () => undefined });
    await themes.refresh();
    expect(names(themes.store.getState().themes)).toEqual(["Bakery", "Shop"]);

    themes.keep(own(2, "Corner shop"));
    themes.remove(themeIdSchema.parse("theme0000000001"));
    await themes.flush();

    expect(names(themes.store.getState().themes)).toEqual(["Corner shop"]);
    expect(api.keep).toHaveBeenCalledWith(own(2, "Corner shop"), true);
    expect(api.remove).toHaveBeenCalledWith("theme0000000001");
  });

  it("isn't told a list that has been read couldn't be, by a read before it (#3162)", async () => {
    const api = fakeApi([own(1, "Bakery")]);
    let fail: (error: Error) => void = () => undefined;
    api.list.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    const themes = createOwnThemes(() => api, { notify: () => undefined });
    const first = themes.refresh();
    await themes.refresh();
    fail(new Error("gone"));
    await first;
    expect(themes.store.getState().read).toBe("done");
    expect(names(themes.store.getState().themes)).toEqual(["Bakery"]);
  });

  it("says the list couldn't be read, until it has been (#3162)", async () => {
    const api = fakeApi([own(1, "Bakery")]);
    api.list.mockRejectedValueOnce(new Error("gone"));
    const themes = createOwnThemes(() => api, { notify: () => undefined });
    render(<OwnThemesUnread ownThemes={themes} />);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(() => themes.refresh());
    expect(screen.getByRole("alert").textContent).toBe(t("theme.own.unread"));

    fireEvent.click(screen.getByRole("button", { name: t("app.readAgain") }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(names(themes.store.getState().themes)).toEqual(["Bakery"]);
  });

  it("reads the list before a theme is named by it, once, and goes on if it can't (#3162)", async () => {
    const theirs = { ...own(1, "Light (yours)") };
    const api = fakeApi([theirs]);
    const themes = createOwnThemes(() => api, { notify: () => undefined });
    const session = sessionWith();
    const asks = themeAsksForTest({ names: themes });
    const blue = { l: 0.5, c: 0.1, h: 250 };

    // Nothing has drawn the list, so nothing has read it: the name would be given twice.
    await setPaletteColor(session, asks, "colors", "primary", blue);
    const name = session.history.document.getState().theme.own?.name;
    expect(name).toBe(
      t("theme.own.defaultNameNumbered", { name: presetName(DEFAULT_THEME.preset), number: "2" }),
    );
    await themes.ready();
    expect(api.list).toHaveBeenCalledOnce();

    const unread = fakeApi();
    unread.list.mockRejectedValue(new Error("gone"));
    const other = sessionWith();
    const names = createOwnThemes(() => unread, { notify: () => undefined });
    expect(
      await setPaletteColor(other, themeAsksForTest({ names }), "colors", "primary", blue),
    ).toBe("changed");
  });

  it("has two changes made at once wait for one read of the list (#3162)", async () => {
    const api = fakeApi([own(1, "Bakery")]);
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 60_000 });
    const listed = () => names(themes.store.getState().themes);
    const first = themes.ready().then(listed);
    const second = themes.ready().then(listed);
    expect(await first).toEqual(["Bakery"]);
    expect(await second).toEqual(["Bakery"]);
    expect(api.list).toHaveBeenCalledOnce();

    // The list opened meanwhile reads it again: it's that read that's waited for.
    const reads: (() => void)[] = [];
    api.list.mockImplementation(
      () =>
        new Promise((resolve) =>
          reads.push(() => resolve({ themes: [own(1, "Bakery")], damaged: false })),
        ),
    );
    const other = createOwnThemes(() => api, { notify: () => undefined });
    const waits = other.ready().then(() => other.store.getState().read);
    const later = other.refresh();
    reads[0]?.();
    await new Promise((resolve) => setTimeout(resolve));
    reads[1]?.();
    await later;
    expect(await waits).toBe("done");
  });

  it("renames a theme once main has kept it: refused, the list is as it was (#3162)", async () => {
    const api = fakeApi([own(1, "Bakery"), own(2, "Shop")]);
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 60_000 });
    await themes.refresh();
    const listed = () => names(themes.store.getState().themes);

    api.keep.mockRejectedValueOnce(new Error("disk full"));
    expect(await themes.rename(own(2, "Corner shop"))).toBe(t("theme.own.renameFailed"));
    expect(listed()).toEqual(["Bakery", "Shop"]);

    api.keep.mockResolvedValueOnce("full");
    expect(await themes.rename(own(2, "Corner shop"))).toBe(t("theme.own.renameFull"));
    expect(listed()).toEqual(["Bakery", "Shop"]);

    // A change still waiting goes first, so its old name can't come after the new one.
    api.keep.mockClear();
    themes.keep(own(2, "Shop"));
    expect(await themes.rename(own(2, "Corner shop"))).toBeUndefined();
    await themes.flush();
    expect(api.keep.mock.calls.map(([theme]) => theme.own.name)).toEqual(["Shop", "Corner shop"]);
    expect(listed()).toEqual(["Corner shop", "Bakery"]);
  });

  it("keeps a run of changes to a theme as one write, after the last (#500 review)", async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    const themes = createOwnThemes(() => api, { notify: () => undefined });

    themes.keep(own(1, "Bakery"));
    themes.keep(own(1, "Bakery, warmer"));
    themes.keep(own(1, "Bakery, warmest"));
    // Listed as it is at once; written once, after a pause.
    expect(names(themes.store.getState().themes)).toEqual(["Bakery, warmest"]);
    expect(api.keep).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);

    expect(api.keep).toHaveBeenCalledOnce();
    expect(api.keep).toHaveBeenCalledWith(own(1, "Bakery, warmest"), expect.any(Boolean));
  });

  it("drops a list read before a change, and lists a change still waiting to be kept", async () => {
    let answer: (listed: OwnThemesListed) => void = () => undefined;
    const api = {
      ...fakeApi(),
      list: vi.fn(
        () =>
          new Promise<OwnThemesListed>((resolve) => {
            answer = resolve;
          }),
      ),
    };
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 60_000 });

    const stale = themes.refresh();
    themes.keep(own(1, "Bakery"));
    answer({ themes: [own(2, "Shop")], damaged: false });
    await stale;
    expect(names(themes.store.getState().themes)).toEqual(["Bakery"]);

    // A list read after it comes with the change in front, until it's kept.
    const fresh = themes.refresh();
    answer({ themes: [own(2, "Shop")], damaged: false });
    await fresh;
    expect(names(themes.store.getState().themes)).toEqual(["Bakery", "Shop"]);
  });

  it("says when a theme couldn't be kept or removed, or My themes is full, and reads the list again", async () => {
    const notify = vi.fn();
    const api = fakeApi([own(2, "Shop")]);
    const themes = createOwnThemes(() => api, { notify });
    const listed = () => names(themes.store.getState().themes);

    api.keep.mockRejectedValueOnce(new Error("disk"));
    themes.keep(own(1, "Bakery"));
    await themes.flush();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("“Bakery” couldn't be saved"));
    await waitFor(() => expect(listed()).toEqual(["Shop"]));

    api.keep.mockResolvedValueOnce("full");
    themes.keep(own(3, "One too many"));
    await themes.flush();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("My themes is full"));
    await waitFor(() => expect(listed()).toEqual(["Shop"]));

    api.remove.mockRejectedValueOnce(new Error("disk"));
    themes.remove(themeIdSchema.parse("theme0000000002"));
    await waitFor(() =>
      expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("couldn't be removed")),
    );
    await waitFor(() => expect(listed()).toEqual(["Shop"]));
  });

  it("asks one question at a time: asking again cancels the one open", async () => {
    const themes = createOwnThemes(() => fakeApi(), { notify: () => undefined });
    const first = themes.askName({ title: "A", initial: "a", confirm: "OK" });
    const second = themes.confirmDelete("Shop", false);
    expect(themes.store.getState().question).toEqual({
      kind: "delete",
      name: "Shop",
      inUse: false,
    });
    themes.answer(true);

    expect(await first).toBeUndefined();
    expect(await second).toBe(true);
    expect(themes.store.getState().question).toBeNull();
  });

  it("lists the site's own theme first when this computer doesn't have it, as the site has it", () => {
    const library = [own(1, "Bakery")];
    expect(ownThemeList(library, DEFAULT_THEME)).toBe(library);
    // The site's copy is the latest of it.
    expect(names(ownThemeList(library, own(1, "Bakery, renamed")))).toEqual(["Bakery, renamed"]);
    expect(names(ownThemeList(library, own(3, "From another computer")))).toEqual([
      "From another computer",
      "Bakery",
    ]);
    // Not one deleted from My themes in this window.
    expect(ownThemeList(library, own(3, "Deleted"), ["theme0000000003"])).toBe(library);
  });

  it("keeps the site's theme whenever it changes while it's the person's own, undo included", async () => {
    const api = fakeApi();
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 0 });
    const session = sessionWith();
    const dialogs = createWindowDialogs();
    const remove = registerOwnThemes(dialogs, session, {
      ownThemes: themes,
      unload: new EventTarget(),
    });
    render(<WindowDialogs registry={dialogs} />);

    // The first change to the built-in theme saves the person's own, without asking (LF-15).
    expect(
      await setPaletteColor(session, themeAsksForTest({ names: themes }), "colors", "primary", {
        l: 0.5,
        c: 0.2,
        h: 30,
      }),
    ).toBe("changed");
    expect(screen.queryByRole("dialog")).toBeNull();

    await waitFor(() => expect(api.keep).toHaveBeenCalledTimes(1));
    expect(api.keep).toHaveBeenLastCalledWith(
      expect.objectContaining({ own: { id: expect.any(String), name: "Light (yours)" } }),
      false,
    );
    // A name the person has already is numbered, not repeated.
    expect(themes.taken()).toContain("Light (yours)");
    // Undoing to the built-in theme keeps nothing; redoing keeps it again.
    act(() => {
      session.history.undo();
    });
    act(() => {
      session.history.redo();
    });
    await waitFor(() => expect(api.keep).toHaveBeenCalledTimes(2));

    remove();
    act(() => {
      session.history.undo();
      session.history.redo();
    });
    await themes.flush();
    expect(api.keep).toHaveBeenCalledTimes(2);
  });

  it("keeps one theme for a colour tried, undone and tried again (LF-15)", async () => {
    const api = fakeApi();
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 0 });
    const session = sessionWith();
    const remove = registerOwnThemes(createWindowDialogs(), session, {
      ownThemes: themes,
      unload: new EventTarget(),
    });

    await setPaletteColor(session, themeAsksForTest({ names: themes }), "colors", "primary", {
      l: 0.5,
      c: 0.2,
      h: 30,
    });
    await waitFor(() => expect(api.keep).toHaveBeenCalledTimes(1));
    act(() => {
      session.history.undo();
    });
    await setPaletteColor(session, themeAsksForTest({ names: themes }), "colors", "primary", {
      l: 0.6,
      c: 0.1,
      h: 200,
    });
    await waitFor(() => expect(api.keep).toHaveBeenCalledTimes(2));

    // The same theme kept twice, in place: one in My themes, not "Light (yours, 2)".
    const ids = api.keep.mock.calls.map(([theme]) => theme.own.id);
    expect(new Set(ids).size).toBe(1);
    expect(themes.store.getState().themes.map((theme) => theme.own.name)).toEqual([
      "Light (yours)",
    ]);
    remove();
  });

  it("sends what's waiting as the window closes", async () => {
    const api = fakeApi();
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 60_000 });
    const unload = new EventTarget();
    registerOwnThemes(createWindowDialogs(), sessionWith(), { ownThemes: themes, unload });

    themes.keep(own(1, "Bakery"));
    expect(api.keep).not.toHaveBeenCalled();
    unload.dispatchEvent(new Event("beforeunload"));

    await waitFor(() => expect(api.keep).toHaveBeenCalledWith(own(1, "Bakery"), true));
  });

  it("deletes the theme the site uses for good, until the site uses another (#500 review)", async () => {
    const api = fakeApi();
    const themes = createOwnThemes(() => api, { notify: () => undefined, delayMs: 0 });
    const session = sessionWith();
    registerOwnThemes(createWindowDialogs(), session, {
      ownThemes: themes,
      unload: new EventTarget(),
    });
    const night = own(1, "Night");
    await switchPreset(session, themeAsksForTest({ names: themes }), night);
    await waitFor(() => expect(api.keep).toHaveBeenCalledTimes(1));

    themes.remove(night.own.id);
    const site = () => session.history.document.getState().theme;
    const { themes: library, deleted } = themes.store.getState();
    expect(ownThemeList(library, site(), deleted)).toEqual([]);
    // A change to the site's theme, its undo and redo, don't bring it back.
    await setPaletteColor(session, themeAsksForTest({ names: themes }), "colors", "primary", {
      l: 0.5,
      c: 0.2,
      h: 30,
    });
    act(() => {
      session.history.undo();
      session.history.redo();
    });
    await themes.flush();
    expect(api.keep).toHaveBeenCalledTimes(1);

    // Once the site uses another theme, the deleted one is forgotten: coming back keeps it again.
    await switchPreset(session, themeAsksForTest({ names: themes }), own(2, "Day"));
    act(() => {
      session.history.undo();
    });
    await waitFor(() =>
      expect(api.keep).toHaveBeenLastCalledWith(
        expect.objectContaining({ own: night.own }),
        expect.any(Boolean),
      ),
    );
  });
});

describe("My themes, the list kept before damaged (#3165)", () => {
  const DAMAGED: OwnThemesListed = { themes: [], damaged: true };
  const damagedNow = (themes: ReturnType<typeof createOwnThemes>) =>
    themes.store.getState().damaged;

  it("says once that a save started a new list, without the list ever being opened", async () => {
    const api = fakeApi();
    const tell = vi.fn();
    const notify = vi.fn();
    const themes = createOwnThemes(() => api, { notify, tell, delayMs: 0 });
    api.keep.mockResolvedValueOnce("new-list");

    themes.keep(own(1, "Bakery"));
    await waitFor(() => expect(tell).toHaveBeenCalledExactlyOnceWith(t("theme.own.newList")));
    themes.keep(own(1, "Bakery, warmer"));
    await waitFor(() => expect(api.keep).toHaveBeenCalledTimes(2));

    expect(tell).toHaveBeenCalledOnce();
    expect(notify).not.toHaveBeenCalled();
    // The list says it until the window goes, though main lists a whole one now.
    await themes.refresh();
    expect(damagedNow(themes)).toBe("new-list");
  });

  it("says it of a rename that started one too", async () => {
    const api = fakeApi();
    const tell = vi.fn();
    const themes = createOwnThemes(() => api, { notify: vi.fn(), tell });
    api.keep.mockResolvedValueOnce("new-list");

    expect(await themes.rename(own(1, "Bakery"))).toBeUndefined();

    expect(tell).toHaveBeenCalledExactlyOnceWith(t("theme.own.newList"));
  });

  it("says nothing of a save main left, as the window closes, nor of a whole list", async () => {
    const api = fakeApi();
    const tell = vi.fn();
    const notify = vi.fn();
    const themes = createOwnThemes(() => api, { notify, tell, delayMs: 60_000 });
    api.keep.mockResolvedValueOnce("left");

    themes.keep(own(1, "Bakery"));
    await themes.flush();
    expect(api.keep).toHaveBeenCalledExactlyOnceWith(own(1, "Bakery"), true);
    await themes.refresh();

    expect(damagedNow(themes)).toBeNull();
    expect(tell).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("shows it where the themes are listed, with no Try Again, and forgets it once it's whole", async () => {
    const api = fakeApi();
    const themes = createOwnThemes(() => api, { notify: vi.fn(), tell: vi.fn() });
    render(<OwnThemesUnread ownThemes={themes} />);
    expect(screen.queryByRole("alert")).toBeNull();

    api.list.mockResolvedValueOnce(DAMAGED);
    await act(() => themes.refresh());
    expect(screen.getByRole("alert").textContent).toBe(t("theme.own.damaged"));
    expect(screen.queryByRole("button")).toBeNull();

    api.keep.mockResolvedValueOnce("new-list");
    themes.keep(own(1, "Bakery"));
    await act(() => themes.flush());
    expect(screen.getByRole("alert").textContent).toBe(t("theme.own.newList"));

    // Damaged again: the new list's message would be untrue.
    api.list.mockResolvedValueOnce(DAMAGED);
    await act(() => themes.refresh());
    expect(screen.getByRole("alert").textContent).toBe(t("theme.own.damaged"));

    await act(() => themes.refresh());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
