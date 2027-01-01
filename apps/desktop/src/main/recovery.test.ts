import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectFailureReason, ProjectResult } from "../shared/ipc-contract.js";
import type { BackupCheck } from "./backup-check.js";
import { type BackupInfo, NotPutBackError } from "./backups.js";
import {
  openOrRecover,
  type Recovery,
  type RecoveryDialogs,
  type RecoveryQuestion,
  recoveryMessage,
} from "./recovery.js";
import type { BackupState } from "./site/site-readers.js";

const opened: ProjectResult = {
  status: "opened",
  project: {
    sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
    name: "Bakery",
    fileName: "Bakery.wforge",
    formatVersion: 1,
    syncService: null,
  },
};
const failed = (reason: ProjectFailureReason): ProjectResult => ({ status: "failed", reason });
const corrupt = failed("corrupt");
const unreadable = failed("unreadable");
const canceled: ProjectResult = { status: "canceled" };

const SITE = "/sites/Bakery.wforge";
const backup = (time: string): BackupInfo => ({
  path: `/backups/p/20261020-${time.replace(":", "")}00-000.wforge`,
  takenAt: new Date(`2026-10-20T${time}:00Z`),
});
const latest = backup("16:00");
const older = backup("15:30");
const oldest = backup("15:00");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A recovery whose session answers `results` in turn, then opens; whose backups are `available`,
 * each readable unless `states` says otherwise. `answers` are the boxes', in turn, then Cancel.
 */
function setUp(
  results: ProjectResult[],
  available: BackupInfo[],
  {
    states = [],
    answers = [],
    ...given
  }: {
    states?: readonly (readonly [BackupInfo, BackupState | "late"])[];
    answers?: ("restore" | "cancel" | { choose: string | undefined })[];
  } & Partial<Recovery> = {},
) {
  const steps: string[] = [];
  const undo = vi.fn(() => void steps.push("undo"));
  const session = {
    open: vi.fn(async () => {
      steps.push("open");
      return results.shift() ?? opened;
    }),
  };
  const backups = {
    list: vi.fn(() => available),
    restore: vi.fn((_from: string, _to: string, _why?: string) => {
      steps.push("restore");
      return { aside: "/sites/aside.wforge", undo };
    }),
  };
  const looked: string[] = [];
  const check = vi.fn<BackupCheck>(async (these) => {
    const found = new Map<string, BackupState>();
    for (const each of these) {
      const state = states.find(([of]) => of === each)?.[1] ?? "readable";
      // Out of time: nothing more is known.
      if (state === "late") break;
      looked.push(each.path);
      found.set(each.path, state);
      if (state === "readable") break;
    }
    return { states: found, stopped: false };
  });
  let chosen: string | undefined;
  const dialogs = {
    ask: vi.fn<RecoveryDialogs["ask"]>(async () => {
      steps.push("ask");
      const answer = answers.shift() ?? "cancel";
      if (typeof answer === "string") return answer;
      chosen = answer.choose;
      return "choose";
    }),
    chooseBackup: vi.fn(async (_folder: string) => chosen),
    notPutBack: vi.fn(async (_path: string) => undefined),
  };
  const saveAgain = vi.fn<Recovery["saveAgain"]>(async () => {
    steps.push("save");
    return "go";
  });
  const run = () => openOrRecover(session, SITE, { backups, check, dialogs, saveAgain, ...given });
  /** What the box offered each time. */
  const asked = () => dialogs.ask.mock.calls.map(([question]) => question);
  return { session, backups, check, looked, dialogs, saveAgain, undo, steps, run, asked };
}

describe("openOrRecover", () => {
  it("opens a healthy site without asking anything", async () => {
    const { run, dialogs, backups, check } = setUp([opened], [latest]);

    await expect(run()).resolves.toEqual(opened);
    expect(dialogs.ask).not.toHaveBeenCalled();
    expect(backups.list).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  it.each(["newer-format", "older-format", "not-found", "unknown"] as const)(
    "passes %s through, checking and offering no backup",
    async (reason) => {
      const { run, dialogs, check } = setUp([failed(reason)], [latest]);

      await expect(run()).resolves.toEqual(failed(reason));
      expect(dialogs.ask).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();
    },
  );

  it("offers backups for a file whose tables or details are wrong", async () => {
    const { run, backups } = setUp([failed("unexpected-schema")], [latest], {
      answers: ["restore"],
    });
    await expect(run()).resolves.toEqual(opened);
    expect(backups.restore).toHaveBeenCalledWith(latest.path, SITE, "damaged");
  });

  it("offers backups for a file whose header was torn off, if it has any", async () => {
    const notASite = failed("not-a-project");
    const torn = setUp([notASite], [latest], { answers: ["restore"] });
    await expect(torn.run()).resolves.toEqual(opened);
    expect(torn.backups.restore).toHaveBeenCalledWith(latest.path, SITE, "damaged");

    // Any other file that isn't a site: no backups, so just the usual failure, no message.
    const other = setUp([notASite], []);
    await expect(other.run()).resolves.toEqual(notASite);
    expect(other.dialogs.ask).not.toHaveBeenCalled();
  });

  it("restores the latest backup of a damaged site and opens it, saving the open site first", async () => {
    const { run, backups, steps, asked, looked } = setUp([corrupt], [latest, older], {
      answers: ["restore"],
    });

    await expect(run()).resolves.toEqual(opened);
    expect(asked()).toEqual([{ why: "damaged", backup: latest, newest: "offered", again: false }]);
    expect(backups.restore).toHaveBeenCalledWith(latest.path, SITE, "damaged");
    // The second save comes once the person has chosen, and before any file is moved (#3164).
    expect(steps).toEqual(["open", "ask", "save", "restore", "open"]);
    // The first that will do is enough.
    expect(looked).toEqual([latest.path]);
  });

  it("restores a backup the user picks, but only one of this site's backups", async () => {
    const pick = setUp([corrupt], [latest, older], { answers: [{ choose: older.path }] });
    await expect(pick.run()).resolves.toEqual(opened);
    expect(pick.dialogs.chooseBackup).toHaveBeenCalledWith("/backups/p");
    expect(pick.backups.restore).toHaveBeenCalledWith(older.path, SITE, "damaged");

    const stranger = setUp([corrupt], [latest], {
      answers: [{ choose: "/somewhere/else.wforge" }],
    });
    await expect(stranger.run()).resolves.toEqual(corrupt);
    expect(stranger.backups.restore).not.toHaveBeenCalled();
  });

  it("leaves the damaged site alone when the user cancels, as canceled, told already (#1733)", async () => {
    for (const answer of ["cancel", { choose: undefined }] as const) {
      const { run, backups, saveAgain } = setUp([corrupt], [latest], { answers: [answer] });

      // Not the failure: a caller would say again what the recovery box just said.
      await expect(run()).resolves.toEqual(canceled);
      expect(backups.restore).not.toHaveBeenCalled();
      expect(saveAgain).not.toHaveBeenCalled();
    }
  });

  it("gives the site's failure without a box when it has no backup yet (#1733)", async () => {
    for (const reason of [corrupt, unreadable]) {
      const { run, dialogs, check } = setUp([reason], []);

      // The caller says why and what to do next: one message, not two.
      await expect(run()).resolves.toEqual(reason);
      expect(dialogs.ask).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();
    }
  });
});

describe("openOrRecover with backups that can't be read (#3164)", () => {
  it("offers the newest backup this version can read, for contents it refuses", async () => {
    const { run, asked, looked, backups } = setUp([unreadable], [latest, older, oldest], {
      states: [[latest, "unreadable"]],
      answers: ["restore"],
    });

    await expect(run()).resolves.toEqual(opened);
    expect(asked()).toEqual([
      { why: "refused", backup: older, newest: "unreadable", again: false },
    ]);
    expect(looked).toEqual([latest.path, older.path]);
    expect(backups.restore).toHaveBeenCalledWith(older.path, SITE, "refused");
  });

  it("offers nothing when none can be read, and the failure says so", async () => {
    const states = [
      [latest, "unreadable"],
      [older, "unreadable"],
    ] as const;
    for (const [reason, said] of [
      [unreadable, unreadable],
      [corrupt, failed("no-readable-backup")],
    ] as const) {
      const { run, dialogs } = setUp([reason], [latest, older], { states });
      await expect(run()).resolves.toEqual(said);
      expect(dialogs.ask).not.toHaveBeenCalled();
    }
  });

  it.each(["unknown", "late"] as const)(
    "offers a backup nobody could check (%s) for a damaged file only",
    async (state) => {
      const states = [
        [latest, "unreadable"],
        [older, state],
      ] as const;
      const damaged = setUp([corrupt], [latest, older], { states });
      await expect(damaged.run()).resolves.toEqual(canceled);
      expect(damaged.asked()).toEqual([
        { why: "damaged", backup: older, newest: "unreadable", again: false },
      ]);

      const refused = setUp([unreadable], [latest, older], { states });
      await expect(refused.run()).resolves.toEqual(unreadable);
      expect(refused.dialogs.ask).not.toHaveBeenCalled();
    },
  );

  it("offers a readable backup before a newer one nobody could check", async () => {
    const { run, asked, looked } = setUp([corrupt], [latest, older, oldest], {
      states: [[latest, "unknown"]],
    });
    await expect(run()).resolves.toEqual(canceled);
    expect(asked().map(({ backup: offered, newest }) => [offered, newest])).toEqual([
      [older, "unchecked"],
    ]);
    expect(looked).toEqual([latest.path, older.path]);
  });

  it("says an update would open the backups of a damaged site that a newer version saved", async () => {
    const all = setUp([corrupt], [latest, older], {
      states: [
        [latest, "newer"],
        [older, "unreadable"],
      ],
    });
    await expect(all.run()).resolves.toEqual(failed("backup-needs-update"));
    expect(all.dialogs.ask).not.toHaveBeenCalled();

    const some = setUp([corrupt], [latest, older], { states: [[latest, "newer"]] });
    await expect(some.run()).resolves.toEqual(canceled);
    expect(some.asked()).toEqual([
      { why: "damaged", backup: older, newest: "needs-update", again: false },
    ]);

    // As does one only its opening showed, when there was no time to check it.
    const late = setUp([corrupt, failed("newer-format")], [latest], {
      states: [[latest, "late"]],
      answers: ["restore"],
    });
    await expect(late.run()).resolves.toEqual(failed("backup-needs-update"));
  });

  it.each(["unknown", "not-found"] as const)(
    "blames no backup when the restored one won't open for a passing reason (%s)",
    async (reason) => {
      const { run, steps, asked } = setUp([corrupt, failed(reason)], [latest, older], {
        answers: ["restore", "restore"],
      });
      // Put back, and to be tried again: never "none can be opened", nor an older one offered.
      await expect(run()).resolves.toEqual(failed("unknown"));
      expect(steps).toEqual(["open", "ask", "save", "restore", "open", "undo"]);
      expect(asked()).toHaveLength(1);
    },
  );

  it("leaves the restored copy for trying again when the site's own file had gone", async () => {
    for (const [reason, undone] of [
      ["unknown", 0],
      ["corrupt", 1],
    ] as const) {
      const { run, backups, undo } = setUp([corrupt, failed(reason)], [latest], {
        answers: ["restore"],
      });
      backups.restore.mockReturnValue({ aside: undefined, undo } as never);
      await run();
      expect(undo).toHaveBeenCalledTimes(undone);
    }
  });

  it("asks again when the backup picked can't be read, moving nothing", async () => {
    const { run, asked, backups, saveAgain, looked } = setUp([corrupt], [latest, older], {
      states: [[older, "unreadable"]],
      answers: [{ choose: older.path }, { choose: older.path }, "cancel"],
    });

    await expect(run()).resolves.toEqual(canceled);
    expect(asked().map(({ backup: offered, again }) => [offered, again])).toEqual([
      [latest, false],
      [latest, true],
      [latest, true],
    ]);
    expect(backups.restore).not.toHaveBeenCalled();
    expect(saveAgain).not.toHaveBeenCalled();
    // Picked again, it isn't checked again.
    expect(looked.filter((path) => path === older.path)).toHaveLength(1);
  });

  it.each([corrupt, unreadable])(
    "puts the site's file back when the restored one won't open, and offers the next ($reason)",
    async (reason) => {
      const { run, asked, steps, backups } = setUp([reason, corrupt], [latest, older], {
        answers: ["restore", "restore"],
      });

      await expect(run()).resolves.toEqual(opened);
      expect(asked().map(({ backup: offered, newest, again }) => [offered, newest, again])).toEqual(
        [
          [latest, "offered", false],
          [older, "unreadable", true],
        ],
      );
      expect(steps.slice(2, 7)).toEqual(["save", "restore", "open", "undo", "ask"]);
      expect(backups.restore.mock.calls.map(([from]) => from)).toEqual([latest.path, older.path]);
    },
  );

  it("says no backup can be opened once the only one has been tried, and never tries it twice", async () => {
    const { run, backups } = setUp([corrupt, corrupt], [latest], { answers: ["restore"] });
    await expect(run()).resolves.toEqual(failed("no-readable-backup"));
    expect(backups.restore).toHaveBeenCalledTimes(1);

    const picked = setUp([corrupt, corrupt], [latest, older], {
      answers: ["restore", { choose: latest.path }, "cancel"],
    });
    await expect(picked.run()).resolves.toEqual(canceled);
    expect(picked.backups.restore).toHaveBeenCalledTimes(1);
  });

  it("says where the site's file is when it can't be put back, and offers nothing more", async () => {
    const aside = "/sites/Bakery (damaged 20261021-090000-000).wforge";
    const { run, undo, dialogs } = setUp([corrupt, corrupt], [latest, older], {
      answers: ["restore"],
    });
    undo.mockImplementation(() => {
      throw new NotPutBackError(aside, Object.assign(new Error(aside), { code: "EBUSY" }));
    });

    await expect(run()).resolves.toEqual(canceled);
    expect(dialogs.notPutBack).toHaveBeenCalledWith(aside);
    expect(dialogs.ask).toHaveBeenCalledTimes(1);
    // Its name is never logged.
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("Bakery");
  });

  it("fails, rather than throws, when a backup can't be put in place", async () => {
    const { run, backups, dialogs } = setUp([corrupt], [latest], { answers: ["restore"] });
    backups.restore.mockImplementation(() => {
      throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    });

    await expect(run()).resolves.toEqual(failed("unknown"));
    expect(dialogs.notPutBack).not.toHaveBeenCalled();
  });

  it("restores nothing when the open site's changes can't be saved and the person keeps working", async () => {
    for (const reason of [corrupt, unreadable]) {
      const { run, backups, session } = setUp([reason], [latest], {
        answers: ["restore"],
        saveAgain: async () => "stay",
      });
      await expect(run()).resolves.toEqual(canceled);
      expect(backups.restore).not.toHaveBeenCalled();
      expect(session.open).toHaveBeenCalledTimes(1);
    }
    // Let go without them, the restore goes on.
    const left = setUp([corrupt], [latest], {
      answers: ["restore"],
      saveAgain: async () => "left-unsaved",
    });
    await expect(left.run()).resolves.toEqual(opened);
  });

  it("asks nothing once Webforge is quitting", async () => {
    const stopped: BackupCheck = async () => ({ states: new Map(), stopped: true });
    for (const reason of [corrupt, unreadable]) {
      const { run, dialogs } = setUp([reason], [latest], { check: stopped });
      await expect(run()).resolves.toEqual(canceled);
      expect(dialogs.ask).not.toHaveBeenCalled();
    }
  });
});

describe("recoveryMessage", () => {
  const question: RecoveryQuestion = {
    why: "damaged",
    backup: latest,
    newest: "offered",
    again: false,
  };

  it("names the latest backup's time and offers restore, choose and cancel", () => {
    const { box, choices } = recoveryMessage(question, "en-GB");

    expect(box.detail).toContain("The latest is from 20 Oct 2026");
    expect(box.buttons).toEqual(["Restore Latest Backup", "Choose a Backup…", "Cancel"]);
    expect(choices).toEqual(["restore", "choose", "cancel"]);
    expect(box.title).toBe("Site File Damaged");
    expect(box.defaultId).toBe(0);
  });

  it("never calls an older backup the latest (#3164)", () => {
    const { box } = recoveryMessage({ ...question, backup: older, newest: "unreadable" }, "en-GB");

    expect(box.detail).toContain("The newest can't be opened, so this would restore the one from");
    expect(box.buttons[0]).toBe("Restore This Backup");
    expect(`${box.detail}${box.buttons.join()}`).not.toMatch(/latest/i);
    expect(box.defaultId).toBe(0);
  });

  it("says to update first for a newest backup that a newer version saved (#3164)", () => {
    const { box } = recoveryMessage(
      { ...question, backup: older, newest: "needs-update" },
      "en-GB",
    );
    expect(box.detail).toContain("to restore that one, choose Cancel and update Webforge first");
    expect(box.detail).toContain("the one from 20 Oct 2026");
    expect(box.detail).not.toContain("can't be opened");
    expect(box.buttons[0]).toBe("Restore This Backup");
    expect(box.buttons[box.defaultId ?? -1]).toBe("Cancel");
  });

  it("never says a newest backup nobody could check can't be opened (#3164)", () => {
    const { box } = recoveryMessage({ ...question, backup: older, newest: "unchecked" }, "en-GB");
    expect(box.detail).toContain(
      "The newest couldn't be checked just now: to try it again, choose Cancel and open the site again.",
    );
    expect(box.detail).not.toContain("can't be opened");
    expect(box.buttons[box.defaultId ?? -1]).toBe("Cancel");
  });

  it("never says a site this version refuses is damaged, and has Cancel as its default (#3164)", () => {
    const { box, choices } = recoveryMessage({ ...question, why: "refused" }, "en-GB");

    expect(box.message).toBe("This version of Webforge can't open this site");
    expect(box.detail).toContain("a backup from 20 Oct 2026");
    expect(JSON.stringify(box)).not.toMatch(/damaged/i);
    expect(box.buttons).toEqual(["Restore This Backup", "Cancel"]);
    expect(box.buttons[box.defaultId ?? -1]).toBe("Cancel");
    expect(box.buttons[box.cancelId ?? -1]).toBe("Cancel");
    expect(choices).toEqual(["restore", "cancel"]);
  });

  it.each(["damaged", "refused"] as const)(
    "says first that the chosen backup can't be opened, asked again (%s, #3164)",
    (why) => {
      expect(recoveryMessage({ ...question, why, again: true }).box.detail).toMatch(
        /^The backup you chose can't be opened either, so nothing was changed\.\n\n/,
      );
    },
  );
});
