import { t } from "@webforge/i18n/main";
import type { AiClient } from "./types.js";

/**
 * Any other app that connects to an MCP server at an address, such as Cursor (4.9, ADR 0021): at
 * its own address, which names it (AIA-19).
 */
export const otherApp = {
  id: "other",
  verifiesServer: false,
  label: () => t("aiApps.client.other.label"),
  defaultName: () => "",
  hint: () => t("aiApps.client.other.hint"),
  copy: {
    label: () => t("aiApps.added.address"),
    copyLabel: () => t("aiApps.added.copyAddress"),
    value: (address) => address,
  },
  note: () => t("aiApps.added.how"),
} as const satisfies AiClient<"other">;
