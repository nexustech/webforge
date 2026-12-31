import { t } from "@webforge/i18n";
import { callMain } from "../call-main.js";
import type { SettingsRegistry } from "./settings-registry.js";

/**
 * Opens Settings at `group` of the part `part`, for a result clicked in a panel, and says so if it
 * fails, logged by `context` (#3138).
 */
export function showSettings(
  settings: Pick<SettingsRegistry, "show">,
  part: string,
  group: string,
  context: string,
): void {
  void callMain(() => settings.show(part, group), { context, failed: t("action.failed") });
}
