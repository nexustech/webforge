import { t } from "./translate.js";

/**
 * A padding or margin side's px, typed in Advanced mode (C4a, #1830), as the editor names it:
 * "Custom" in Simple mode, which shows no px (UI rules §8.3); in Advanced, "Custom (13 px)" beside
 * the sizes, or "13 px" alone where it is the side's whole value. The grips, their picker and the
 * Edit panel's Space fields all name it so.
 */
export function boxPxName(
  px: number,
  advanced: boolean,
  among: "sizes" | "alone" = "sizes",
): string {
  if (!advanced) return t("editPanel.box.custom");
  return t(among === "sizes" ? "editPanel.box.customPx" : "editPanel.box.px", { px: String(px) });
}
