import { dirname } from "node:path";
import { t } from "@webforge/i18n/main";
import type { ProjectResult } from "../shared/ipc-contract.js";
import type { BackupInfo, Backups } from "./backups.js";
import type { ProjectSession } from "./project-session.js";
import { samePath } from "./site/site-paths.js";

/** What the user chose for a damaged site. */
export type RecoveryChoice = "latest" | "choose" | "cancel";

/** Native dialogs of the recovery flow, injected so it can be tested without Electron. */
export type RecoveryDialogs = {
  /** Explains that the site is damaged and asks what to do; `backups` is newest first. */
  ask(backups: readonly BackupInfo[]): Promise<RecoveryChoice>;
  /** Lets the user pick one of the backups in `folder`; `undefined` if they cancel. */
  chooseBackup(folder: string): Promise<string | undefined>;
};

/** The message box texts for a damaged site, with the latest backup's time. */
export function recoveryMessage(latest: BackupInfo, locale?: string) {
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    latest.takenAt,
  );
  return {
    title: t("storage.recovery.title"),
    message: t("storage.recovery.message"),
    detail: t("storage.recovery.detail", { when }),
    buttons: [
      t("storage.recovery.restoreLatest"),
      t("storage.recovery.chooseBackup"),
      t("storage.recovery.cancel"),
    ],
  };
}

/**
 * Opens the site at `path`, and if the file is damaged (ADR 0003: e.g. torn by a sync client,
 * reported as `corrupt`, or as `not-a-project` when the header is gone but backups exist) offers
 * its backups instead of failing: restore the latest, pick another, or leave it. The
 * damaged file is kept next to the restored one (see {@link Backups.restore}). Left, it's
 * `canceled`: the person has been told, so no caller says it again (#1733).
 */
export async function openOrRecover(
  session: Pick<ProjectSession, "open">,
  path: string,
  backups: Pick<Backups, "list" | "restore">,
  dialogs: RecoveryDialogs,
): Promise<ProjectResult> {
  const result = await session.open(path);
  if (result.status !== "failed") {
    return result;
  }
  // A copy torn in its first page loses SQLite's header and fails as "not a project"; it is still
  // a damaged site if Webforge has backups of that file.
  const damaged = result.reason === "corrupt" || result.reason === "not-a-project";
  if (!damaged) {
    return result;
  }
  const available = backups.list(path);
  const latest = available[0];
  if (latest === undefined) {
    // No box (#1733, UI rules §9.2): it decided nothing, and every caller says the file is
    // damaged and what to do next (the start screen's message, the editor's, a hand-off's box).
    return result;
  }
  const choice = await dialogs.ask(available);
  // Declined, having been told it's damaged: nothing more to say (#1733), so no caller repeats it.
  if (choice === "cancel") return { status: "canceled" };
  let backup: string | undefined;
  if (choice === "latest") {
    backup = latest.path;
  } else {
    const chosen = await dialogs.chooseBackup(dirname(latest.path));
    if (chosen === undefined) return { status: "canceled" };
    // Only one of this site's backups, never an arbitrary file, replaces the site.
    backup = available.find((info) => samePath(info.path, chosen))?.path;
  }
  if (backup === undefined) {
    return result;
  }
  backups.restore(backup, path);
  return session.open(path);
}
