import { createHistoryManager, type HistoryEntry } from "@webforge/history";
import type { SiteDoc } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import type { Announcement, EditKind } from "./editor-session.js";
import { undoEntry } from "./undo-entry.js";
import {
  installUndoToasts,
  UNASKED_TOAST_DURATION_MS,
  UNDO_TOAST_DURATION_MS,
} from "./undo-toasts.js";

type Doc = { items: string[] };

/** A history with one step per label, each adding an item. */
function historyWith(...labels: string[]) {
  const history = createHistoryManager<Doc>({ initial: { items: [] } });
  for (const label of labels) {
    history.run(label, (draft) => {
      draft.items.push(label);
    });
  }
  const idOf = (label: string) =>
    history.state.getState().entries.find((entry) => entry.label === label)?.id ?? "";
  const items = () => history.document.getState().items;
  return { history, idOf, items };
}

describe("undoEntry (D4)", () => {
  it("undoes the step while it is still the current one", () => {
    const { history, idOf, items } = historyWith("Added Hero", "Deleted Heading");

    expect(undoEntry(history, idOf("Deleted Heading"))).toBe(true);

    expect(items()).toEqual(["Added Hero"]);
    expect(history.state.getState().cursor).toBe(1);
  });

  it("after later edits, jumps to just before the step and keeps the later ones redoable", () => {
    const { history, idOf, items } = historyWith("Added Hero", "Deleted Heading", "Edited Text");

    expect(undoEntry(history, idOf("Deleted Heading"))).toBe(true);

    expect(items()).toEqual(["Added Hero"]);
    expect(history.state.getState()).toMatchObject({ cursor: 1, canRedo: true });
  });

  it("jumps to the opened page when the step was the first one", () => {
    const { history, idOf, items } = historyWith("Deleted Heading", "Edited Text");

    expect(undoEntry(history, idOf("Deleted Heading"))).toBe(true);

    expect(items()).toEqual([]);
  });

  it("reports that nothing changed while a gesture is in progress", () => {
    const { history, idOf, items } = historyWith("Added Hero", "Deleted Heading");
    const gesture = history.begin("Changed Section padding");

    expect(undoEntry(history, idOf("Deleted Heading"))).toBe(false);

    gesture.cancel();
    expect(items()).toEqual(["Added Hero", "Deleted Heading"]);
  });

  it("does nothing when the step is already undone or no longer exists", () => {
    const { history, idOf, items } = historyWith("Added Hero", "Deleted Heading");
    const deleted = idOf("Deleted Heading");
    history.undo();

    expect(undoEntry(history, deleted)).toBe(false);
    history.run("Edited Text", (draft) => {
      draft.items.push("Edited Text");
    });
    expect(undoEntry(history, deleted)).toBe(false);
    expect(items()).toEqual(["Added Hero", "Edited Text"]);
  });
});

describe("installUndoToasts", () => {
  function setUp() {
    const { history, idOf, items } = historyWith("Added Hero", "Deleted Heading");
    let listener:
      | ((
          entry: HistoryEntry<null>,
          kind: EditKind,
          announced: Announcement,
          before?: SiteDoc,
        ) => void)
      | undefined;
    const stop = vi.fn();
    const session = {
      history,
      onEntryAdded: vi.fn((added: typeof listener) => {
        listener = added;
        return stop;
      }),
    };
    const show = vi.fn(() => "toast-1");
    const dismiss = vi.fn();
    const flush = vi.fn();
    const remove = installUndoToasts(
      session,
      {
        show,
        dismiss,
        whenOff: (listener) => {
          listener();
          return () => undefined;
        },
      },
      flush,
    );
    const entry = history.state.getState().entries.find((e) => e.id === idOf("Deleted Heading"));
    return {
      entry: entry as HistoryEntry<null>,
      items,
      listener: () => listener,
      history,
      show,
      dismiss,
      flush,
      remove,
      stop,
    };
  }

  it("shows 'Deleted … · Undo' after a delete, and only then", () => {
    const { entry, listener, show } = setUp();

    listener()?.({ ...entry, label: "Added Hero" }, "insert", false);
    listener()?.(entry, "remove", false);

    expect(show).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith("Deleted Heading", {
      duration: UNDO_TOAST_DURATION_MS,
      action: { label: "Undo", onClick: expect.any(Function) },
      onDismiss: expect.any(Function),
      onAutoClose: expect.any(Function),
    });
  });

  it("shows the toast for an edit that asks for it, whatever its kind: Site Check's Fix (#1164)", () => {
    const { entry, listener, show } = setUp();

    listener()?.({ ...entry, label: "Added page 'Privacy'" }, "insert", true);

    expect(show).toHaveBeenCalledWith(
      "Added page 'Privacy'",
      expect.objectContaining({ action: { label: "Undo", onClick: expect.any(Function) } }),
    );
  });

  it("says an edit's own words when it gives them: a theme colour's reach (LF-15)", () => {
    const { entry, listener, show } = setUp();

    listener()?.(
      { ...entry, label: "Changed brand colour" },
      "props",
      "Brand colour changed on 6 pages",
    );

    expect(show).toHaveBeenCalledWith(
      "Brand colour changed on 6 pages",
      expect.objectContaining({ action: { label: "Undo", onClick: expect.any(Function) } }),
    );
  });

  it("shows a toast with an id in place of the one before it, and stops watching that one (M1)", () => {
    const { entry, listener, show, dismiss, history } = setUp();
    const said = { message: "Changed every Button on your site (12)", id: "theme-look:Button" };

    listener()?.({ ...entry, label: "Changed the theme's look for Button" }, "props", said);
    listener()?.(entry, "props", said);

    expect(show).toHaveBeenCalledTimes(2);
    // The same toast, updated: the second has the first's id.
    const ids = show.mock.calls.map((call) => (call as unknown as [string, { id?: string }])[1].id);
    expect(ids[0]).toMatch(/^theme-look:Button/);
    expect(ids[1]).toBe(ids[0]);
    // The first step undone some other way leaves the toast, which now offers the second's Undo.
    history.undo();
    history.undo();
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("counts a toast's time from the change it says, not the one it replaced (#2873)", () => {
    vi.useFakeTimers();
    try {
      const { entry, listener, dismiss, history } = setUp();
      const said = { message: "Changed every Button on your site (12)", id: "theme-look:Button" };
      const [first] = history.state.getState().entries;
      listener()?.({ ...entry, id: first?.id ?? "", label: "Added Hero" }, "props", said);
      vi.advanceTimersByTime(5_000);
      listener()?.(entry, "props", said);
      vi.advanceTimersByTime(5_000);
      expect(dismiss).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends a text edit in progress, then undoes the delete from the toast", () => {
    const { entry, items, listener, show, flush } = setUp();
    listener()?.(entry, "remove", false);

    (
      show.mock.calls[0] as unknown as [string, { action: { onClick(): void } }]
    )[1].action.onClick();

    expect(flush).toHaveBeenCalledOnce();
    expect(items()).toEqual(["Added Hero"]);
  });

  it("closes the toast once its step is undone some other way", () => {
    const { entry, history, listener, dismiss } = setUp();
    listener()?.(entry, "remove", false);

    history.run("Edited Text", (draft) => {
      draft.items.push("Edited Text");
    });
    expect(dismiss).not.toHaveBeenCalled();
    history.jumpTo(null);

    expect(dismiss).toHaveBeenCalledWith("toast-1");
    expect(dismiss).toHaveBeenCalledOnce();
    history.redo();
    history.undo();
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("keeps the notice of a change made unasked longer, and closes it once a step follows (#2543)", () => {
    const { entry, history, items, listener, show, dismiss } = setUp();
    const said = {
      message: "Deleted Heading · 6 pages changed",
      id: "unasked",
      unasked: true,
    } as const;
    listener()?.(entry, "remove", said);

    expect(show).toHaveBeenCalledWith(
      "Deleted Heading · 6 pages changed",
      expect.objectContaining({
        id: expect.stringMatching(/^unasked/),
        duration: UNASKED_TOAST_DURATION_MS,
      }),
    );
    expect(UNASKED_TOAST_DURATION_MS).toBeGreaterThan(UNDO_TOAST_DURATION_MS);
    // A later step: the notice goes, so its Undo can't undo that step too.
    history.run("Edited Text", (draft) => {
      draft.items.push("Edited Text");
    });
    expect(dismiss).toHaveBeenCalledWith("toast-1");
    expect(items()).toEqual(["Added Hero", "Deleted Heading", "Edited Text"]);
  });

  it("gives a name's next toast a new id once its last has closed, so a closing one can't take it", () => {
    const { entry, history, listener, show } = setUp();
    const said = {
      message: "Deleted Heading \u00b7 6 pages changed",
      id: "unasked",
      unasked: true,
    } as const;
    listener()?.(entry, "remove", said);
    // Its step undone: the notice closes, keeping its id until it has gone.
    history.undo();
    history.redo();
    listener()?.(entry, "remove", said);

    const ids = show.mock.calls.map((call) => (call as unknown as [string, { id?: string }])[1].id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toMatch(/^unasked/);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("undoes nothing from an unasked notice once the click's flush has made a later step", () => {
    const { entry, history, items, listener, show, flush } = setUp();
    const said = {
      message: "Deleted Heading \u00b7 6 pages changed",
      id: "unasked",
      unasked: true,
    } as const;
    listener()?.(entry, "remove", said);
    // The canvas's held text, ended by the click, is a step of its own.
    flush.mockImplementation(() => {
      history.run("Edited Text", (draft) => {
        draft.items.push("Edited Text");
      });
    });

    (
      show.mock.calls[0] as unknown as [string, { action: { onClick(): void } }]
    )[1].action.onClick();

    expect(flush).toHaveBeenCalledOnce();
    expect(items()).toEqual(["Added Hero", "Deleted Heading", "Edited Text"]);
  });

  it("undoes nothing from a notice held past its time once the click's flush has made a later step (#2873)", () => {
    vi.useFakeTimers();
    try {
      const { entry, items, listener, history, show, flush } = setUp();
      listener()?.(entry, "remove", false);
      vi.advanceTimersByTime(UNDO_TOAST_DURATION_MS);
      flush.mockImplementation(() => {
        history.run("Edited Text", (draft) => {
          draft.items.push("Edited Text");
        });
      });
      const [, options] = show.mock.calls[0] as unknown as [
        string,
        { action: { onClick: () => void } },
      ];
      options.action.onClick();
      expect(items()).toEqual(["Added Hero", "Deleted Heading", "Edited Text"]);
      expect(show).toHaveBeenLastCalledWith(
        "Other changes have been made since, so this wasn't undone. To go back, click a step in Undo History.",
        expect.objectContaining({ duration: UNDO_TOAST_DURATION_MS, action: undefined }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing when its step was undone some other way just before the click (#2873)", () => {
    vi.useFakeTimers();
    try {
      const { entry, listener, history, show } = setUp();
      listener()?.(entry, "remove", false);
      vi.advanceTimersByTime(UNDO_TOAST_DURATION_MS);
      history.undo();
      const [, options] = show.mock.calls[0] as unknown as [
        string,
        { action: { onClick: () => void } },
      ];
      options.action.onClick();
      expect(show).toHaveBeenCalledOnce();
      expect(history.state.getState().cursor).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops watching a toast that closed on its own", () => {
    const { entry, history, listener, show, dismiss } = setUp();
    listener()?.(entry, "remove", false);

    (show.mock.calls[0] as unknown as [string, { onAutoClose(): void }])[1].onAutoClose();
    history.undo();

    expect(dismiss).not.toHaveBeenCalled();
  });

  it("stops listening when removed", () => {
    const { remove, stop } = setUp();

    remove();

    expect(stop).toHaveBeenCalledOnce();
  });
});
