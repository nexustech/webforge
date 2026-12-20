import { t } from "@webforge/i18n/main";
import { claudeCodeCommand } from "../mcp-setup.js";
import type { AiClient } from "./types.js";

/**
 * Claude Code (5.13, AIA-13): at its own address directly, added by a command the person runs.
 * Its setup is two steps (#1245): the command that adds it, to copy, and starting Claude Code. No
 * key (AIA-19), so the command works the same in any shell.
 */
export const claudeCode = {
  id: "claudeCode",
  verifiesServer: false,
  label: () => t("aiApps.client.claudeCode.label"),
  defaultName: () => t("aiApps.client.claudeCode.label"),
  hint: () => t("aiApps.client.claudeCode.hint"),
  setup: {
    title: () => t("aiApps.client.claudeCode.steps"),
    steps: (address) => [
      {
        text: t("aiApps.client.claudeCode.step1"),
        command: {
          value: claudeCodeCommand(address),
          copyLabel: t("aiApps.client.claudeCode.copyCommand"),
        },
      },
      { text: t("aiApps.client.claudeCode.step2") },
    ],
  },
} as const satisfies AiClient<"claudeCode">;
