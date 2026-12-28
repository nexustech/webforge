import { newId, type SiteDoc, type SiteDocumentChange, validateSiteChanges } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitResult } from "../../shared/ipc-contract.js";
import type { EditorSession } from "../editor/editor-session.js";
import { sessionWith } from "../testing/fixtures.js";
import { type Autosave, createAutosave } from "./autosave.js";

const setName = (name: string) => (draft: SiteDoc) => {
  draft.settings.general.name = name;
};

let session: EditorSession;
let commits: SiteDocumentChange[][];
let commit: ReturnType<
  typeof vi.fn<(changes: readonly SiteDocumentChange[]) => Promise<CommitResult>>
>;
let autosave: Autosave;

/** Starts autosave; `saved` is what the file holds, the session's site unless given. */
function start(options: { saved?: SiteDoc | undefined } = {}): void {
  const saved = "saved" in options ? options.saved : session.history.document.getState();
  autosave = createAutosave({ document: session.history.document, saved, commit });
}

/** The content a change puts, for assertions. */
const contentOf = (change: SiteDocumentChange | undefined) =>
  change?.type === "put" ? change.content : undefined;

const edit = (name: string) => session.edit("props", `Changed site name to ${name}`, setName(name));
const status = () => autosave.status.getState().status;

beforeEach(() => {
  vi.useFakeTimers();
  session = sessionWith();
  commits = [];
  commit = vi.fn(async (changes: readonly SiteDocumentChange[]): Promise<CommitResult> => {
    commits.push([...changes]);
    return { status: "saved" };
  });
});

afterEach(() => {
  autosave.dispose();
  vi.useRealTimers();
});

describe("createAutosave", () => {
  it("starts as saved and saves only the changed documents 2 s after editing pauses", async () => {
    start();
    expect(status()).toBe("saved");

    edit("Rosa's");
    expect(status()).toBe("unsaved");
    await vi.advanceTimersByTimeAsync(1_900);
    expect(commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);

    expect(commits).toEqual([
      [
        {
          type: "put",
          id: "settings",
          kind: "settings",
          content: session.history.document.getState().settings,
        },
      ],
    ]);
    expect(status()).toBe("saved");
  });

  it("restarts the pause with every change, but saves at least every 30 s", async () => {
    start();

    for (let second = 0; second < 29; second += 1) {
      edit(`Name ${second}`);
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(commit).toHaveBeenCalledTimes(1);
    expect(contentOf(commits[0]?.[0])).toMatchObject({ general: { name: "Name 28" } });
  });

  it("saves at once on flush, and does nothing when nothing changed", async () => {
    start();
    await autosave.flush();
    expect(commit).not.toHaveBeenCalled();

    edit("Now");
    await autosave.flush();

    expect(commit).toHaveBeenCalledTimes(1);
    expect(status()).toBe("saved");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("writes every document of a new, empty site straight away", async () => {
    start({ saved: undefined });
    await vi.advanceTimersByTimeAsync(0);

    expect(commits[0]?.map((change) => change.id)).toEqual(
      expect.arrayContaining(["site", "settings", "theme", "layout", "media", "code", "menu"]),
    );
    expect(status()).toBe("saved");
  });

  it("never changes the undo history", async () => {
    start();
    edit("One");
    edit("Two");
    const before = session.history.state.getState();

    await autosave.flush();

    expect(session.history.state.getState()).toBe(before);
    expect(session.history.undo()).toBe(true);
    expect(session.history.document.getState().settings.general.name).toBe("One");
  });

  it("saves again when undo goes back past what was saved", async () => {
    start();
    edit("One");
    await autosave.flush();

    session.history.undo();
    expect(status()).toBe("unsaved");
    await autosave.flush();

    expect(contentOf(commits[1]?.[0])).toMatchObject({ general: { name: "My site" } });
  });

  it("saves changes made during a save in a save of their own", async () => {
    let release: (result: CommitResult) => void = () => undefined;
    commit.mockImplementationOnce(
      (changes) =>
        new Promise((resolve) => {
          commits.push([...changes]);
          release = resolve;
        }),
    );
    start();
    edit("One");
    const first = autosave.flush();
    expect(status()).toBe("saving");

    edit("Two");
    const second = autosave.flush();
    release({ status: "saved" });
    await first;
    await second;

    expect(commits.map((changes) => contentOf(changes[0]))).toEqual([
      expect.objectContaining({ general: expect.objectContaining({ name: "One" }) }),
      expect.objectContaining({ general: expect.objectContaining({ name: "Two" }) }),
    ]);
    expect(status()).toBe("saved");
  });

  it("reports a failed save and tries again on the next flush", async () => {
    commit.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    commit.mockRejectedValueOnce(new Error("IPC gone"));
    start();
    edit("One");

    await autosave.flush();
    expect(status()).toBe("error");
    edit("Two");
    expect(status()).toBe("error");
    await autosave.flush();
    expect(status()).toBe("error");
    await autosave.flush();

    expect(status()).toBe("saved");
    // Each retry sends everything since the last successful save.
    expect(commit).toHaveBeenCalledTimes(3);
  });

  it("keeps an edit made while a failed save was running unsaved", async () => {
    let release: (result: CommitResult) => void = () => undefined;
    commit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    start();
    edit("One");
    const saving = autosave.flush();
    edit("Two");
    release({ status: "failed", reason: "unknown" });
    await saving;

    expect(status()).toBe("error");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(status()).toBe("saved");
  });

  it("drops what it was saving, and saves nothing more, once another site has replaced this one (R6)", async () => {
    start();
    commit.mockResolvedValueOnce({ status: "failed", reason: "stale-session" });

    edit("Rosa's");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(commit).toHaveBeenCalledOnce();
    // Said as a failed save, not "Saving…" for good (#2447).
    expect(autosave.status.getState()).toEqual({ status: "error", failure: "stale-session" });
    // Neither later edits, nor a flush, nor the 30 s timer send anything to the new site.
    edit("Rosa's Bakery");
    await autosave.flush();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(commit).toHaveBeenCalledOnce();
    expect(autosave.status.getState()).toEqual({ status: "error", failure: "stale-session" });
  });

  it("sends nothing more from a flush that waited on the refused save (#2447)", async () => {
    let release: (result: CommitResult) => void = () => undefined;
    commit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    start();
    edit("One");
    const refusedSave = autosave.flush();
    // A blur, Ctrl/Cmd+S or main's flush request while that save is still out.
    edit("Two");
    const waiting = autosave.flush();
    release({ status: "failed", reason: "stale-session" });
    await Promise.all([refusedSave, waiting]);

    expect(commit).toHaveBeenCalledOnce();
    expect(autosave.status.getState()).toEqual({ status: "error", failure: "stale-session" });
  });

  it("saves nothing more to a read-only site, and goes on saying why (#2468)", async () => {
    start();
    commit.mockResolvedValueOnce({ status: "failed", reason: "read-only" });
    edit("One");
    await autosave.flush();
    expect(commit).toHaveBeenCalledOnce();

    edit("Two");
    await autosave.flush();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(commit).toHaveBeenCalledOnce();
    expect(autosave.status.getState()).toEqual({ status: "error", failure: "read-only" });
  });

  it.each(["no-site", "no-copy", "unknown"] as const)(
    "sends the same changes again after %s, as the next try may work (#2468)",
    async (reason) => {
      start();
      commit.mockResolvedValueOnce({ status: "failed", reason });
      edit("One");
      await autosave.flush();
      expect(autosave.status.getState()).toEqual({ status: "error", failure: reason });

      // A blur, with nothing changed since: the same opening back after `no-site`, say.
      await autosave.flush();

      expect(commit).toHaveBeenCalledTimes(2);
      expect(contentOf(commits[0]?.[0])).toMatchObject({ general: { name: "One" } });
      expect(autosave.status.getState()).toEqual({ status: "saved" });
    },
  );

  describe("a site main refuses as invalid (#2468)", () => {
    /** The statuses shown from now on, each once as it changes. */
    function watch(): string[] {
      const seen: string[] = [];
      autosave.status.subscribe((next, previous) => {
        if (next.status !== previous.status) seen.push(next.status);
      });
      return seen;
    }

    const invalid = { status: "error", failure: "invalid" } as const;

    /** Starts autosave with a main that checks each save as the real one does, and refuses. */
    function startChecked(): void {
      let stored = session.history.document.getState();
      commit.mockImplementation(async (changes) => {
        const next = validateSiteChanges(stored, changes);
        if (!next.success) return { status: "failed", reason: "invalid" };
        stored = next.data;
        return { status: "saved" };
      });
      start();
    }

    /** Empties the first section's private note, which the site's schema refuses (#3010). */
    const emptyNote = () =>
      session.edit("props", "Edited the note", (draft) => {
        const section = draft.pages[draft.homePageId]?.doc.content[0];
        if (section === undefined) throw new Error("The home page has no section");
        section.props.note = "";
      });

    it("doesn't send the refused site again, and still says it isn't saved", async () => {
      startChecked();
      emptyNote();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(commit).toHaveBeenCalledOnce();
      expect(autosave.status.getState()).toEqual(invalid);

      // A blur, a page change or Ctrl/Cmd+S: each settles, as a close waits for it.
      await autosave.flush();
      await autosave.flush();
      await vi.advanceTimersByTimeAsync(30_000);

      expect(commit).toHaveBeenCalledOnce();
      expect(autosave.status.getState()).toEqual(invalid);
    });

    it("saves an Undo of the change at once, not after the usual pause", async () => {
      startChecked();
      emptyNote();
      await autosave.flush();
      expect(autosave.status.getState()).toEqual(invalid);
      const seen = watch();

      session.history.undo();
      await vi.advanceTimersByTimeAsync(299);
      expect(commit).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);

      expect(commit).toHaveBeenCalledTimes(2);
      expect(autosave.status.getState()).toEqual({ status: "saved" });
      // Never "Saving…" in between.
      expect(seen).toEqual(["saved"]);
    });

    it("says Not saved throughout while later edits leave the fault, then saves them all", async () => {
      startChecked();
      emptyNote();
      await autosave.flush();
      const seen = watch();

      edit("One");
      await vi.advanceTimersByTimeAsync(300);
      expect(commit).toHaveBeenCalledTimes(2);
      expect(autosave.status.getState()).toEqual(invalid);
      expect(seen).toEqual([]);

      session.edit("props", "Edited the note", (draft) => {
        const section = draft.pages[draft.homePageId]?.doc.content[0];
        if (section !== undefined) section.props.note = "Ask Rosa";
      });
      await vi.advanceTimersByTimeAsync(300);
      expect(autosave.status.getState()).toEqual({ status: "saved" });
      // The usual pause again, once a save has worked.
      edit("Two");
      await vi.advanceTimersByTimeAsync(1_999);
      expect(commit).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(commit).toHaveBeenCalledTimes(4);
    });

    it("says Saved at once when a drag is cancelled back to what the file holds", async () => {
      start();
      commit.mockResolvedValueOnce({ status: "failed", reason: "invalid" });
      const drag = session.history.begin("Changed the name");
      drag.update(setName("One"));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(autosave.status.getState()).toEqual(invalid);

      drag.update(setName("Two"));
      drag.cancel();

      expect(autosave.status.getState()).toEqual({ status: "saved" });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(commit).toHaveBeenCalledOnce();
      // And the next change has the usual pause.
      edit("Three");
      await vi.advanceTimersByTimeAsync(1_999);
      expect(commit).toHaveBeenCalledOnce();
    });

    it("waits for a save still out when a drag is cancelled, then says Saved", async () => {
      let release: (result: CommitResult) => void = () => undefined;
      commit.mockResolvedValueOnce({ status: "failed", reason: "invalid" });
      commit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
      start();
      const drag = session.history.begin("Changed the name");
      drag.update(setName("One"));
      await vi.advanceTimersByTimeAsync(2_000);
      drag.update(setName("Two"));
      await vi.advanceTimersByTimeAsync(300);
      expect(commit).toHaveBeenCalledTimes(2);

      drag.cancel();
      expect(autosave.status.getState()).toEqual(invalid);
      // Saved after all: what the file holds now is put back.
      release({ status: "saved" });
      await vi.advanceTimersByTimeAsync(2_000);

      expect(contentOf(commits[0]?.[0])).toMatchObject({ general: { name: "My site" } });
      expect(autosave.status.getState()).toEqual({ status: "saved" });
    });

    it("sends an edit made while the refused save was out", async () => {
      let release: (result: CommitResult) => void = () => undefined;
      commit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
      start();
      edit("One");
      const saving = autosave.flush();
      edit("Two");
      release({ status: "failed", reason: "invalid" });
      await saving;
      expect(autosave.status.getState()).toEqual(invalid);

      await vi.advanceTimersByTimeAsync(300);

      expect(contentOf(commits[0]?.[0])).toMatchObject({ general: { name: "Two" } });
      expect(autosave.status.getState()).toEqual({ status: "saved" });
    });

    it("says Saved by itself when undone back to what the file holds, sending nothing", async () => {
      startChecked();
      // A page the site's order doesn't have: undone, every document is the object it was.
      session.edit("insert", "Added a page", (draft) => {
        const home = draft.pages[draft.homePageId];
        if (home === undefined) throw new Error("The site has no home page");
        const id = newId("page");
        draft.pages[id] = { ...home, id, slug: "prices" };
      });
      await autosave.flush();
      expect(autosave.status.getState()).toEqual(invalid);

      session.history.undo();
      await vi.advanceTimersByTimeAsync(300);

      expect(commit).toHaveBeenCalledOnce();
      expect(autosave.status.getState()).toEqual({ status: "saved" });
      // And the next change has the usual pause.
      edit("One");
      await vi.advanceTimersByTimeAsync(1_999);
      expect(commit).toHaveBeenCalledOnce();
    });
  });

  it("stops saving once disposed", async () => {
    start();
    edit("One");
    autosave.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    await autosave.flush();

    expect(commit).not.toHaveBeenCalled();
  });

  it("sends nothing from a flush that waited on a save when it was disposed (#2447)", async () => {
    let release: (result: CommitResult) => void = () => undefined;
    commit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    start();
    edit("One");
    const saving = autosave.flush();
    edit("Two");
    const waiting = autosave.flush();
    autosave.dispose();
    release({ status: "saved" });
    await Promise.all([saving, waiting]);

    expect(commit).toHaveBeenCalledOnce();
  });

  it("ignores the result of a save that finishes after dispose", async () => {
    let release: (result: CommitResult) => void = () => undefined;
    commit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    start();
    edit("One");
    const saving = autosave.flush();
    autosave.dispose();
    release({ status: "saved" });
    await saving;

    expect(status()).toBe("saving");
  });
});
