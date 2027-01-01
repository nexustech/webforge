import { dirname } from "node:path";
import { t } from "@webforge/i18n/main";
import type { MessageBoxOptions } from "electron";
import type { ProjectFailureReason, ProjectResult } from "../shared/ipc-contract.js";
import { type BackupCheck, createBackupCheck } from "./backup-check.js";
import { type BackupInfo, type Backups, NotPutBackError, type Restored } from "./backups.js";
import { failure } from "./project-results.js";
import type { ProjectSession } from "./project-session.js";
import { samePath } from "./site/site-paths.js";
import type { SiteReaders } from "./site/site-readers.js";
import type { LeaveAnswer } from "./site/site-switch.js";

/** What the user chose for a site that won't open. */
export type RecoveryChoice = "restore" | "choose" | "cancel";

/** What the recovery asks: whether to restore `backup` in place of a site that won't open. */
export type RecoveryQuestion = {
  /** The file is `damaged`, or whole but this version can't read the site in it (`refused`). */
  readonly why: "damaged" | "refused";
  /** The backup offered. */
  readonly backup: BackupInfo;
  /**
   * The newest there is: the one offered; or why an older one is. It can't be opened, opens only in
   * a newer version, or couldn't be checked just now, and may well open.
   */
  readonly newest: "offered" | "unreadable" | "needs-update" | "unchecked";
  /** Asked again, as the backup just chosen couldn't be opened. */
  readonly again: boolean;
};

/** Native dialogs of the recovery flow, injected so it can be tested without Electron. */
export type RecoveryDialogs = {
  /** Says why the site won't open and asks what to do. */
  ask(question: RecoveryQuestion): Promise<RecoveryChoice>;
  /** Lets the user pick one of the backups in `folder`; `undefined` if they cancel. */
  chooseBackup(folder: string): Promise<string | undefined>;
  /** Says the site's own file couldn't be put back after a restore, and is at `path` (#3164). */
  notPutBack(path: string): Promise<void>;
};

/** The text under a damaged site's message, by what's known of its newest backup. */
const DAMAGED_DETAIL = {
  offered: "storage.recovery.detail",
  unreadable: "storage.recovery.detailOlder",
  "needs-update": "storage.recovery.detailNeedsUpdate",
  unchecked: "storage.recovery.detailUnchecked",
} as const satisfies Record<RecoveryQuestion["newest"], string>;

/** The message box for a site that won't open, and what each of its buttons chooses. */
export function recoveryMessage(
  question: RecoveryQuestion,
  locale?: string,
): {
  readonly box: Pick<
    MessageBoxOptions,
    "title" | "message" | "detail" | "defaultId" | "cancelId"
  > & { buttons: string[] };
  readonly choices: readonly RecoveryChoice[];
} {
  const { why, backup, newest, again } = question;
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    backup.takenAt,
  );
  const first = again ? `${t("storage.recovery.chosenUnreadable")}\n\n` : "";
  const cancel = t("storage.recovery.cancel");
  if (why === "refused") {
    return {
      box: {
        message: t("storage.recovery.refused.message"),
        detail: first + t("storage.recovery.refused.detail", { when }),
        buttons: [t("storage.recovery.restoreThis"), cancel],
        // The site's file is whole and newer than the backup, so leaving it alone is the safe answer.
        defaultId: 1,
        cancelId: 1,
      },
      choices: ["restore", "cancel"],
    };
  }
  return {
    box: {
      title: t("storage.recovery.title"),
      message: t("storage.recovery.message"),
      detail: first + t(DAMAGED_DETAIL[newest], { when }),
      buttons: [
        t(newest === "offered" ? "storage.recovery.restoreLatest" : "storage.recovery.restoreThis"),
        t("storage.recovery.chooseBackup"),
        cancel,
      ],
      // Cancel when the newest may still open, as the text says: an older one loses newer work.
      defaultId: newest === "needs-update" || newest === "unchecked" ? 2 : 0,
      cancelId: 2,
    },
    choices: ["restore", "choose", "cancel"],
  };
}

/** What {@link openOrRecover} offers a site's backups with. */
export type Recovery = {
  readonly backups: Pick<Backups, "list" | "restore">;
  /** Finds the backups this version can read. */
  readonly check: BackupCheck;
  /** The boxes of one opening. */
  readonly dialogs: RecoveryDialogs;
  /**
   * Saves the open site once more before a backup is restored (#3164): the check and the questions
   * take a while, and the window goes on working. `stay` when that can't be done and the person
   * keeps working: nothing is restored then.
   */
  readonly saveAgain: () => Promise<LeaveAnswer>;
};

/** What every opening offers a site's backups with; the boxes are made anew for each. */
export type RecoveryParts = Pick<Recovery, "backups" | "check"> & {
  readonly dialogs: () => RecoveryDialogs;
};

/** The app's {@link RecoveryParts}: its backups, checked in threads `readers` gives. */
export function recoveryParts(
  readers: Pick<SiteReaders, "withReader">,
  backups: RecoveryParts["backups"],
  dialogs: RecoveryParts["dialogs"],
): RecoveryParts {
  return { backups, check: createBackupCheck(readers), dialogs };
}

/**
 * Opens sites with {@link openOrRecover}: `left` is what leaving the open site answered, given to
 * `saveAgain` before a backup is restored.
 */
export function siteOpener(
  session: Pick<ProjectSession, "open">,
  { backups, check, dialogs }: RecoveryParts,
  saveAgain: (left: LeaveAnswer) => Promise<LeaveAnswer>,
): (path: string, left: LeaveAnswer) => Promise<ProjectResult> {
  return (path, left) =>
    openOrRecover(session, path, {
      backups,
      check,
      dialogs: dialogs(),
      saveAgain: () => saveAgain(left),
    });
}

/** Why a file won't open when its contents are at fault: trying again can't help. */
const CONTENT_FAILURES: ReadonlySet<ProjectFailureReason> = new Set([
  "corrupt",
  "not-a-project",
  "unexpected-schema",
  "unreadable",
  "newer-format",
  "older-format",
] as const);

/**
 * The failures of a damaged file. A copy torn in its first page loses SQLite's header and fails as
 * "not a project"; it is still a damaged site if Webforge has backups of that file.
 */
const DAMAGED: ReadonlySet<ProjectFailureReason> = new Set([
  "corrupt",
  "not-a-project",
  "unexpected-schema",
] as const);

/**
 * Opens the site at `path`, and offers its backups instead of failing when they could help:
 *
 * - **The file is damaged** (ADR 0003: e.g. torn by a sync client, see {@link DAMAGED}): restore the newest, pick another, or
 *   leave it.
 * - **The file is whole, but this version can't read the site in it** (#3164): restore the newest it
 *   can read, or leave it. Never for a site from a newer version, which an update opens.
 *
 * A backup known to be unreadable is never offered or restored. The site's own file is kept next to
 * the restored one (see {@link Backups.restore}), and goes back if that won't open after all. One that won't open for a passing reason, as another
 * program has it, isn't called unreadable: the opening fails, to be tried again. Left,
 * it's `canceled`: the person has been told, so no caller says it again (#1733).
 */
export async function openOrRecover(
  session: Pick<ProjectSession, "open">,
  path: string,
  { backups, check, dialogs, saveAgain }: Recovery,
): Promise<ProjectResult> {
  const result = await session.open(path);
  if (result.status !== "failed") return result;
  const why = result.reason === "unreadable" ? "refused" : "damaged";
  if (why === "damaged" && !DAMAGED.has(result.reason)) return result;
  const available = backups.list(path);
  const newest = available[0];
  // No box (#1733, UI rules §9.2): it decided nothing, and every caller says why the site won't
  // open and what to do next (the start screen's message, the editor's, a hand-off's box).
  if (newest === undefined) return result;

  /** The backups that can't be opened: as the check says, or as one that was restored showed. */
  const ruledOut = new Set<string>();
  /** Those of them that an update of Webforge would open. */
  const needUpdate = new Set<string>();
  const ruleOut = (at: string, newer: boolean) => {
    ruledOut.add(at);
    if (newer) needUpdate.add(at);
  };
  /** What to say of the newest, with `offered` offered. */
  const newestIs = (offered: BackupInfo): RecoveryQuestion["newest"] => {
    if (offered === newest) return "offered";
    if (needUpdate.has(newest.path)) return "needs-update";
    return ruledOut.has(newest.path) ? "unreadable" : "unchecked";
  };
  /** Checks `these`, and rules out each that can't be read; `undefined` when stopped by a quit. */
  const checked = async (these: readonly BackupInfo[]) => {
    const found = await check(these);
    for (const [at, state] of found.states) {
      if (state === "unreadable" || state === "newer") ruleOut(at, state === "newer");
    }
    return found.stopped ? undefined : found.states;
  };

  for (let again = false; ; again = true) {
    const states = await checked(available.filter((each) => !ruledOut.has(each.path)));
    if (states === undefined) return { status: "canceled" };
    // One nobody could check will do for a damaged file, when none is known to be readable.
    const offered =
      available.find((each) => states.get(each.path) === "readable") ??
      (why === "damaged" ? available.find((each) => !ruledOut.has(each.path)) : undefined);
    if (offered === undefined) {
      if (why === "refused") return result;
      const reason = needUpdate.size > 0 ? "backup-needs-update" : "no-readable-backup";
      return { status: "failed", reason };
    }
    const choice = await dialogs.ask({ why, backup: offered, newest: newestIs(offered), again });
    // Declined, having been told why: nothing more to say (#1733), so no caller repeats it.
    if (choice === "cancel") return { status: "canceled" };
    let backup = offered;
    if (choice === "choose") {
      const chosen = await dialogs.chooseBackup(dirname(newest.path));
      if (chosen === undefined) return { status: "canceled" };
      // Only one of this site's backups, never an arbitrary file, replaces the site.
      const found = available.find((info) => samePath(info.path, chosen));
      if (found === undefined) return result;
      if (!ruledOut.has(found.path) && (await checked([found])) === undefined) {
        return { status: "canceled" };
      }
      if (ruledOut.has(found.path)) continue;
      backup = found;
    }
    if ((await saveAgain()) === "stay") return { status: "canceled" };
    let restored: Restored;
    try {
      restored = backups.restore(backup.path, path, why);
      const opened = await session.open(path);
      if (opened.status !== "failed") return opened;
      const passing = !CONTENT_FAILURES.has(opened.reason);
      // With no file of the site's own to put back, the copy stays, for trying again to open.
      if (!passing || restored.aside !== undefined) restored.undo();
      // The backup isn't to blame, so it's offered again next time. Never the copy's own reason:
      // "no longer there" would be said of the site's file, which is back.
      if (passing) return { status: "failed", reason: "unknown" };
      ruleOut(backup.path, opened.reason === "newer-format");
    } catch (error) {
      const failed = failure(error);
      if (!(error instanceof NotPutBackError)) return failed;
      // Where the site's own file is, which no other message knows; then there's no more to say.
      await dialogs.notPutBack(error.path);
      return { status: "canceled" };
    }
  }
}
