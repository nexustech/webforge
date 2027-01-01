import { optionalLabel } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { VersionSummary, VersionsApi } from "../../../shared/ipc/versions.js";
import { starterSite } from "../../../shared/starter-site.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { versionHistoryArea } from "../../versions/area.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  menuItem,
  openMenu,
  settle,
  twice,
  type,
} from "./call-judge.test-helper.js";
import { chosen, OPEN_SITE, resetStart, SAVED_NOT_OPENED, told } from "./start.test-helper.js";

// Version History's calls (#3162): from its panel, and File › Save Version….

const VERSION: VersionSummary = {
  id: "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
  name: "Before the new menu",
  reason: "manual",
  createdAt: "2026-11-06T10:05:00.000Z",
  bytes: 524_288,
};
const NAME = VERSION.name;

/** Version History with one version, main answering well but for `given`. */
const history =
  (given: Partial<VersionsApi> = {}): CallEntry["draw"] =>
  (give) => {
    resetStart();
    const older = starterSite();
    older.settings.general.name = "As it was";
    const api = fakePreloadApi({
      project: told,
      versions: {
        list: async () => ({ status: "ok", versions: [VERSION], bytes: VERSION.bytes }),
        save: async () => ({ status: "saved", version: VERSION }),
        update: async () => ({ status: "updated" }),
        delete: async () => ({ status: "deleted" }),
        cleanUp: async () => ({ status: "cleaned", freedBytes: 1024 }),
        readSite: async () => ({ status: "ok", site: older }),
        openAsNewSite: async () => ({ status: "opened", project: OPEN_SITE }),
        ...given,
      },
    });
    give(api.versions);
    return drawArea({
      area: versionHistoryArea,
      api,
      session: sessionWith(),
      commands: [COMMAND_IDS.saveVersion],
      panel: "versionHistory",
    });
  };

const more = () => openMenu(t("versionHistory.actions", { name: NAME }));

/** An item of the version's menu that asks first: then its dialog's button makes the call. */
const asked = (item: string) => async () => {
  await more();
  await settle();
  await click(menuItem(item));
  await settle();
};

const SKIPPED = "A version of the site as it is was saved moments ago, so there's nothing to save";

const SECONDS = {
  noStop: "It works on the site's own file, in seconds at most: stopping it halfway could harm it",
};

export const versionsEntries = {
  list: [{ name: "Version History's list, as its panel opens", draw: history() }],
  save: [
    {
      name: "Save Version, in its dialog",
      draw: history(),
      before: async () => {
        await click(button(t("versionHistory.save")));
        await settle();
        await type(t("versionHistory.saveDialog.name"), "Before the spring menu");
      },
      reasons: ["read-only", "not-saved", "no-answer"],
      alsoWell: { skipped: SKIPPED },
      press: () => button(t("versionHistory.saveDialog.confirm"), true),
      long: SECONDS,
    },
    {
      name: "Restore Version, which saves the site as it is first",
      draw: history(),
      before: asked(t("versionHistory.restore")),
      reasons: ["read-only", "not-saved", "no-answer"],
      alsoWell: { skipped: SKIPPED },
      press: () => button(t("versionHistory.restore.confirm")),
      long: SECONDS,
    },
  ],
  readSite: [
    {
      name: "Restore Version, which reads it",
      draw: history(),
      before: asked(t("versionHistory.restore")),
      reasons: ["newer-format", "older-format"],
      press: () => button(t("versionHistory.restore.confirm")),
      long: SECONDS,
    },
  ],
  update: [
    {
      name: "Rename, in a version's dialog",
      draw: history(),
      before: async () => {
        await asked(t("versionHistory.rename"))();
        await type(optionalLabel(t("versionHistory.rename.name")), "The summer menu");
      },
      reasons: ["read-only"],
      press: () => button(t("versionHistory.rename.confirm")),
      long: SECONDS,
    },
    {
      name: "Keep This Version, in a version's menu",
      // One the app saved: the person's own are kept as it is.
      draw: history({
        list: async () => ({
          status: "ok",
          versions: [{ ...VERSION, reason: "on-publish" }],
          bytes: VERSION.bytes,
        }),
      }),
      before: more,
      press: () => menuItem(t("versionHistory.keep")),
    },
  ],
  delete: [
    {
      name: "Delete Version, once asked",
      draw: history(),
      before: asked(t("versionHistory.delete")),
      alsoWell: { "not-found": "It's already gone, as the person wanted" },
      press: () => button(t("versionHistory.delete.confirm")),
    },
  ],
  cleanUp: [
    {
      name: "Clean Up",
      draw: history(),
      reasons: ["read-only", "not-saved", "no-answer"],
      press: () => button(t("versionHistory.cleanUp")),
      long: SECONDS,
    },
  ],
  openAsNewSite: [
    {
      name: "Open as New Site…, in a version's menu",
      draw: history(),
      before: more,
      reasons: ["not-made", "not-found"],
      answers: SAVED_NOT_OPENED,
      press: () => menuItem(t("versionHistory.openAsNewSite")),
      meanwhileSent: chosen,
      long: SECONDS,
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
