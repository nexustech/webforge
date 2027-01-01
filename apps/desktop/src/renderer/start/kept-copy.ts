import { toast } from "@webforge/editor-ui";
import { reason, refusal, t } from "@webforge/i18n";
import type { KeptCopyInfo, SaveKeptCopyResult } from "../../shared/ipc/project.js";
import { callMain } from "../call-main.js";
import type { WindowContext } from "../editor/areas.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { siteSession } from "../storage/index.js";
import { type MainAsks, sayWhileSlow } from "./say-while-slow.js";

/** What the person is told once the copy is saved, or why it wasn't. */
function tell(result: SaveKeptCopyResult): void {
  if (result.status === "saved") {
    toast.success(t("site.keptCopy.saved", { name: result.fileName }), {
      description: t("site.keptCopy.savedDescription"),
    });
  } else if (result.status === "failed") {
    toast.error(
      result.reason === "open-site"
        ? refusal("site.keptCopy.saveOverOpenSite")
        : t("site.keptCopy.saveFailed"),
    );
  }
}

/** What the toast says of a copy just kept: the releases it's for, when they're known. */
function keptMessage(kept: Extract<KeptCopyInfo, { status: "kept" }>): string {
  const { first, last } = kept;
  if (first === null || last === null) return t("site.keptCopy.keptUnnamed");
  const versions = first === last ? first : t("site.keptCopy.versions", { first, last });
  return t("site.keptCopy.kept", { versions });
}

/**
 * File → Save the Copy from Before the Update… (#1525, UC-2): the open site's file as an older
 * Webforge wrote it, kept before this one first wrote it in a newer format, saved as a site file of
 * its own for that version to open. Main asks where and copies it, byte for byte. Off while it
 * runs. Returns its run, for the toast that offers it, and its removal.
 */
function registerKeptCopyCommand(
  registry: CommandRegistry,
  save: () => Promise<SaveKeptCopyResult>,
  main: MainAsks,
): { readonly run: () => Promise<void>; readonly dispose: () => void } {
  const run = async () => {
    registry.update(COMMAND_IDS.saveKeptCopy, availability(reason("site.keptCopy.saving")));
    try {
      const saved = await callMain(
        () => sayWhileSlow(save, t("site.keptCopy.working"), main, { asksFirst: true }),
        { context: "site.saveKeptCopy", failed: t("site.keptCopy.saveFailed") },
      );
      if (saved !== undefined) tell(saved);
    } finally {
      registry.update(COMMAND_IDS.saveKeptCopy, { enabled: true });
    }
  };
  const dispose = registry.register({
    id: COMMAND_IDS.saveKeptCopy,
    label: t("command.saveKeptCopy"),
    menu: "file",
    run,
  });
  return { run, dispose };
}

/**
 * Looks for the open site's kept copy as the window starts, and again when one is kept: registers
 * its command once there is one, and toasts about one kept now. Returns what stops both.
 */
export function connectKeptCopy({ api, commands }: Pick<WindowContext, "api" | "commands">) {
  let command: ReturnType<typeof registerKeptCopyCommand> | undefined;
  let stopped = false;
  /** Offers the copy, if the site has one: in the File menu, and when `announce`, in a toast. */
  const offer = async (announce: boolean) => {
    // The copy of the site this page was loaded for (R6, #663).
    const kept = await api.project.keptCopy(siteSession());
    if (stopped || kept.status !== "kept") return;
    command ??= registerKeptCopyCommand(
      commands,
      () => api.project.saveKeptCopy(siteSession()),
      api.project,
    );
    const offered = command;
    if (announce) {
      toast(keptMessage(kept), {
        description: t("site.keptCopy.keptDescription"),
        action: { label: t("site.keptCopy.save"), onClick: () => void offered.run() },
      });
    }
  };
  const offerLogged = (announce: boolean) =>
    // silent: looking for the copy is the window's own work, which nobody is waiting on.
    void callMain(() => offer(announce), { context: "site.keptCopy" });
  offerLogged(false);
  const stop = api.app.onCopyKept(() => offerLogged(true));
  return () => {
    stopped = true;
    stop();
    command?.dispose();
  };
}
