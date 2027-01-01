import { toast } from "@webforge/editor-ui";
import { reason, refusal, t } from "@webforge/i18n";
import type { SaveSiteZipResult } from "../../shared/ipc-contract.js";
import { callMain } from "../call-main.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { type MainAsks, sayWhileSlow } from "./say-while-slow.js";

/** Why a copy wasn't saved, and what to do. */
function whyNot(why: Extract<SaveSiteZipResult, { status: "failed" }>["reason"]): string {
  switch (why) {
    case "too-large":
      return t("site.zip.tooLarge");
    case "own-file":
      return refusal("site.zip.ownFile");
    case "not-saved":
      return t("site.zip.notSaved");
    case "no-answer":
      return t("site.zip.noAnswer");
    default:
      return t("site.zip.saveFailed");
  }
}

/** What the person is told once a copy is saved, or why it wasn't. */
function tell(result: SaveSiteZipResult): void {
  if (result.status === "saved") {
    toast.success(t("site.zip.saved", { name: result.fileName }), {
      description: t("site.zip.savedDescription"),
    });
  } else if (result.status === "failed") {
    toast.error(whyNot(result.reason));
  }
}

/**
 * File → Save a Copy as ZIP… (4.7, F-SITE-5): the whole site, with its versions, as one ZIP file
 * for a backup or another computer, which Open Site from ZIP… opens again. Main asks where, saves
 * the last changes and writes it. Not Export, which makes the website. Off while it runs.
 */
export function registerSaveSiteZipCommand(
  registry: CommandRegistry,
  save: () => Promise<SaveSiteZipResult>,
  main: MainAsks,
): () => void {
  const run = async () => {
    registry.update(COMMAND_IDS.saveSiteZip, availability(reason("site.zip.saving")));
    try {
      const saved = await callMain(
        () => sayWhileSlow(save, t("site.zip.working"), main, { asksFirst: true }),
        { context: "site.saveZip", failed: t("site.zip.saveFailed") },
      );
      if (saved !== undefined) tell(saved);
    } finally {
      registry.update(COMMAND_IDS.saveSiteZip, { enabled: true });
    }
  };
  return registry.register({
    id: COMMAND_IDS.saveSiteZip,
    label: t("command.saveSiteZip"),
    menu: "file",
    run,
  });
}
