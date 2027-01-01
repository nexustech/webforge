import { t } from "@webforge/i18n";
import type { McpStatus } from "../../../shared/ipc/mcp.js";
import { aiAppsArea } from "../../ai-apps/area.js";
import { CLAUDE, fakeMcp } from "../../ai-apps/fake-mcp.test-helper.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  control,
  settle,
  twice,
  type,
} from "./call-judge.test-helper.js";

// AI Apps' calls (#3162): whether AI apps may connect, and each one added, set up and removed.

/** AI Apps, from the File menu, on `domain`'s calls. */
export const aiApps =
  (domain: "mcp" | "clipboard", start: Partial<McpStatus> = {}): CallEntry["draw"] =>
  (give) => {
    const api = fakePreloadApi({
      mcp: fakeMcp(start).mcp,
      clipboard: { copyText: async () => null },
    });
    give(api[domain]);
    return drawArea({
      area: aiAppsArea,
      api,
      session: sessionWith(),
      commands: [COMMAND_IDS.aiApps],
    });
  };

const command = () => button(t("aiApps.command"));

export const openAiApps = async () => {
  await click(command());
  await settle();
};

const NAME = "My helper";

/** The form of an app being added, its name typed. */
const adding = async (kind?: string) => {
  await openAiApps();
  await click(button(t("aiApps.add")));
  if (kind !== undefined) await click(button(kind));
  await type(t("aiApps.add.name"), NAME);
};

/** The setup of an app just added. */
export const added = async (kind?: string) => {
  await adding(kind);
  await click(button(t("aiApps.add.confirm")));
  await settle();
};

const SAME_CHOICE = twice("It asks for the same again, which changes nothing");

const NO_STOP = { noStop: "Main answers in a moment: nothing of it waits for the network" };

export const mcpEntries = {
  status: [
    {
      name: "AI Apps, as it opens",
      draw: aiApps("mcp"),
      press: command,
      long: NO_STOP,
      excused: [twice("AI Apps reads it again every two seconds, to follow what connects")],
    },
  ],
  setEnabled: [
    {
      name: "Let AI apps connect, in AI Apps",
      draw: aiApps("mcp", { enabled: false, address: null }),
      before: openAiApps,
      press: () => control(t("aiApps.enabled")),
      excused: [SAME_CHOICE],
    },
  ],
  setUnasked: [
    {
      name: "Work without asking on this site, in an app's row",
      draw: aiApps("mcp"),
      before: openAiApps,
      press: () => control(t("aiApps.unasked.for", { name: CLAUDE.name })),
      excused: [SAME_CHOICE],
    },
  ],
  add: [
    {
      name: "Add, in AI Apps",
      draw: aiApps("mcp"),
      before: () => adding(),
      press: () => button(t("aiApps.add.confirm")),
      long: NO_STOP,
    },
  ],
  install: [
    {
      name: "Install in Claude Desktop, once it's added",
      draw: aiApps("mcp"),
      before: () => added(),
      press: () => button(t("aiApps.client.claude.install")),
      long: NO_STOP,
    },
  ],
  remove: [
    {
      name: "Remove, once asked, in an app's row",
      draw: aiApps("mcp"),
      before: async () => {
        await openAiApps();
        await click(button(t("aiApps.remove", { name: CLAUDE.name })));
      },
      press: () => button(t("aiApps.removeConfirm")),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
