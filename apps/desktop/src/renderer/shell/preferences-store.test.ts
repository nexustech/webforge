import { type EditorLevel, toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { DEFAULT_PREFERENCES, type Preferences } from "../../shared/ipc/prefs.js";
import { setFailureLog } from "../log.js";
import { createPreferencesStore, followLayoutLock } from "./preferences-store.js";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Saving that goes nowhere, for a test that doesn't check it. */
const NO_SAVE = { preferences: async () => undefined };

describe("createPreferencesStore (R9)", () => {
  it("starts from the preferences it's given, in Design mode unless given another", () => {
    expect(
      createPreferencesStore({ preferences: DEFAULT_PREFERENCES }, NO_SAVE).getState(),
    ).toEqual({
      preferences: DEFAULT_PREFERENCES,
      mode: "design",
    });
    const dark = { ...DEFAULT_PREFERENCES, theme: "dark" as const };
    expect(
      createPreferencesStore({ preferences: dark, mode: "content" }, NO_SAVE).getState(),
    ).toEqual({
      preferences: dark,
      mode: "content",
    });
  });

  it("changes several groups one after another, each kept, and saves each change", () => {
    const save = vi.fn(async () => undefined);
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      { preferences: save },
    );
    const seen = vi.fn();
    store.subscribe(seen);

    store.change({ theme: "dark" });
    store.change({ editorLevel: "advanced" });

    expect(store.getState().preferences).toMatchObject({ theme: "dark", editorLevel: "advanced" });
    expect(save.mock.calls).toEqual([[{ theme: "dark" }], [{ editorLevel: "advanced" }]]);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("switches the mode and remembers it, and does nothing for the mode it is in", () => {
    const save = vi.fn(async () => "kept" as const);
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      { ...NO_SAVE, mode: save },
    );

    store.changeMode("design");
    expect(save).not.toHaveBeenCalled();
    store.changeMode("content");
    expect(store.getState().mode).toBe("content");
    expect(save).toHaveBeenCalledExactlyOnceWith("content");
  });

  it("says once that changes to the preferences couldn't be saved (#3138)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      {
        preferences: async () => Promise.reject(new Error("disk full")),
      },
    );

    store.change({ theme: "dark" });
    store.change({ theme: "light" });
    await vi.waitFor(() => expect(said).toHaveBeenCalledTimes(2));
    // The same notice both times, so a second one takes the first's place.
    for (const call of said.mock.calls) {
      expect(call).toEqual([
        t("preferences.saveFailed"),
        { id: "preferences.saveFailed", ...UNTIL_CLOSED },
      ]);
    }
  });

  it("takes that away once a later change is saved, whatever an older one answers (#3138)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const gone = vi.spyOn(toast, "dismiss").mockImplementation(() => "");
    const saves: PromiseWithResolvers<unknown>[] = [];
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      {
        preferences: () => {
          const save = Promise.withResolvers<unknown>();
          saves.push(save);
          return save.promise;
        },
      },
    );
    const answered = () => new Promise((resolve) => setTimeout(resolve, 0));
    for (const theme of ["dark", "light", "dark", "light"] as const) store.change({ theme });

    saves[1]?.reject(new Error("disk full"));
    await answered();
    expect(said).toHaveBeenCalledOnce();
    // Asked before the one that failed: it says nothing of it.
    saves[0]?.resolve(null);
    await answered();
    expect(gone).not.toHaveBeenCalled();

    saves[3]?.resolve(null);
    await answered();
    expect(gone).toHaveBeenCalledExactlyOnceWith("preferences.saveFailed");
    // The last save has this one's change too.
    saves[2]?.reject(new Error("disk full"));
    await answered();
    expect(said).toHaveBeenCalledOnce();
  });

  it("says once that the mode isn't remembered, until a switch has been (#3162)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const dismissed = vi.spyOn(toast, "dismiss").mockImplementation(() => "");
    const answers: ("kept" | "can't" | "failed" | Error)[] = [];
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      {
        ...NO_SAVE,
        mode: async () => {
          const answer = answers.shift() ?? "kept";
          if (answer instanceof Error) throw answer;
          return answer;
        },
      },
    );
    /** Switches to the other mode, main answering `answer`: how many times it has been said. */
    const switched = async (answer: "kept" | "can't" | "failed" | Error) => {
      answers.push(answer);
      store.changeMode(store.getState().mode === "design" ? "content" : "design");
      await new Promise((resolve) => setTimeout(resolve, 0));
      return said.mock.calls.length;
    };

    // A read-only site, or one closed meanwhile: nothing the person could do.
    expect(await switched("can't")).toBe(0);
    expect(await switched("failed")).toBe(1);
    expect(said).toHaveBeenCalledWith(t("preferences.modeFailed"), expect.anything());
    expect(await switched(new Error("gone"))).toBe(1);
    expect(await switched("kept")).toBe(1);
    expect(dismissed).toHaveBeenCalledOnce();
    expect(await switched(new Error("gone"))).toBe(2);
    said.mockRestore();
    dismissed.mockRestore();
  });

  it("says nothing of a mode it has left since, when that answer comes last (#3162)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const answers: ((kept: "kept" | "failed") => void)[] = [];
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      { ...NO_SAVE, mode: () => new Promise((resolve) => answers.push(resolve)) },
    );

    store.changeMode("content");
    store.changeMode("design");
    answers[1]?.("kept");
    answers[0]?.("failed");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });

  it("keeps a change it could not save, and logs only the failure's code (R12)", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);
    const store = createPreferencesStore(
      { preferences: DEFAULT_PREFERENCES },
      {
        preferences: async () => Promise.reject(new Error("disk full")),
        mode: async () => Promise.reject(new TypeError("gone")),
      },
    );

    store.change({ theme: "dark" });
    store.changeMode("content");
    await vi.waitFor(() => expect(failures).toHaveBeenCalledTimes(2));

    expect(store.getState()).toMatchObject({ preferences: { theme: "dark" }, mode: "content" });
    expect(failures.mock.calls).toEqual([
      ["preferences.save", "Error"],
      ["editor-mode.save", "TypeError"],
    ]);
    setFailureLog(undefined);
  });
});

describe("followLayoutLock (2.20, B1)", () => {
  it("says whether the mode locks the layout, now and as that changes", () => {
    const store = createPreferencesStore({ preferences: DEFAULT_PREFERENCES }, NO_SAVE);
    const locked: boolean[] = [];

    const stop = followLayoutLock(store, (next) => locked.push(next));
    store.changeMode("content");
    store.change({ theme: "dark" });
    store.changeMode("design");
    stop();
    store.changeMode("content");

    expect(locked).toEqual([false, true, false]);
  });
});

describe("the editor's level (#1832)", () => {
  it("is the same choice in the preferences as in editor-ui's EditorLevelProvider", () => {
    expectTypeOf<Preferences["editorLevel"]>().toEqualTypeOf<EditorLevel>();
  });
});
