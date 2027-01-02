import type { ReadonlyStore } from "@webforge/history";
import { formatFacts, formatNumber, plural, t } from "@webforge/i18n";
import type { CheckReport } from "@webforge/site-check";
import { disposers } from "../editor/disposers.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import type { PanelRegistry } from "../shell/panels.js";
import { recordUsage } from "../usage.js";
import { countsByLevel, toFixCount } from "./counts.js";

/**
 * What the title bar's Site Check button says (#1009): "5 to fix · 13 tips", *Must fix* and
 * *Should fix* counted together, either left out at none, or "No problems" with nothing at all.
 * The title bar shows only what most needs doing (#1166, UR-16): "5 to fix", else "13 tips", else
 * "No problems". Its name and its tooltip are the whole count. At the title bar's narrowest it's the
 * number to fix alone, and nothing beside the icon for tips or no problems, so a number there always
 * means things to fix (#3080).
 */
export function siteCheckStatus(report: CheckReport): {
  readonly status: string;
  readonly shortStatus: string;
  readonly leastStatus: string | undefined;
} {
  const toFix = toFixCount(report);
  const tips = countsByLevel(report).tip;
  const parts = [
    ...(toFix === 0 ? [] : [plural("siteCheck.button.toFix", toFix)]),
    ...(tips === 0 ? [] : [plural("siteCheck.count.tip", tips)]),
  ];
  const [first] = parts;
  const leastStatus = toFix === 0 ? undefined : formatNumber(toFix);
  const clear = t("siteCheck.button.clear");
  return first === undefined
    ? { status: clear, shortStatus: clear, leastStatus }
    : { status: formatFacts(parts), shortStatus: first, leastStatus };
}

/** What Site Check's command takes besides the command registry. */
type SiteCheckCommandDeps = {
  /** Where its panel is shown. */
  readonly panels: Pick<PanelRegistry, "show">;
  readonly panelId: string;
  /** The latest check's report, which the button shows as it changes. */
  readonly state: ReadonlyStore<{ readonly report: CheckReport }>;
};

/**
 * Site Check's command (#1009), which opens its panel: the title bar's button, showing what the
 * latest check found as it changes, and Site › Site Check (#1165). Returns a function that removes it.
 */
export function registerSiteCheckCommand(
  commands: Pick<CommandRegistry, "register" | "update">,
  { panels, panelId, state }: SiteCheckCommandDeps,
): () => void {
  const remove = commands.register({
    id: COMMAND_IDS.siteCheck,
    label: t("siteCheck.title"),
    // Site › Site Check too (#1165), beside Version History.
    menu: "site",
    ...siteCheckStatus(state.getState().report),
    run: () => {
      // Opened, and what it had found then, by rule and level (5.40): never where or what.
      recordUsage({
        kind: "siteCheck",
        found: state
          .getState()
          .report.results.filter((result) => result.findings.length > 0)
          .map(({ rule, level }) => ({ rule, level })),
      });
      panels.show(panelId);
    },
  });
  const stop = state.subscribe(({ report }, before) => {
    if (report !== before.report) {
      commands.update(COMMAND_IDS.siteCheck, siteCheckStatus(report));
    }
  });
  return disposers(remove, stop).dispose;
}
