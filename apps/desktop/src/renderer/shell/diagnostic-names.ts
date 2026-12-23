import { isMessageKey, type MessageKey, t } from "@webforge/i18n";
// biome-ignore lint/plugin/no-fixed-component-list: Diagnostics never names a site's own component, the person's content (#2158)
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { TEMPLATE_IDS } from "@webforge/templates";
import { AI_CLIENTS } from "../../shared/ai-clients/index.js";
import type { DiagnosticCount } from "../../shared/diagnostic-counts.js";
import { QUICK_START_STEPS } from "../../shared/usage.js";
import { COMMAND_FAMILIES, type CommandFamily } from "./command-ids.js";

/**
 * The words Help › Diagnostics… shows for a count's name (#1447): the app's own words for it, never
 * the name the summary stores (`quickStart`, `cafe`, `details`), which the saved report keeps. A
 * template, a step, a component, a Site Check rule or an AI app is named as the app names it
 * elsewhere, a command by its label where it's registered; the rest have their own words. A name
 * this build doesn't list (a report kept by another version) is "something this version doesn't
 * list".
 */
export function nameWords(
  field: DiagnosticCount,
  name: string,
  commandLabel: (id: string) => string | undefined = () => undefined,
): string {
  return wordsOf(field, name, commandLabel) ?? t("diagnostics.name.unknown");
}

/**
 * The family words of a command whose id is made from something else (`page.goto.<page>`): one for
 * each family (`COMMAND_FAMILIES`, #2002), so a new family can't go without them.
 */
const FAMILY_WORDS: Readonly<Record<CommandFamily, MessageKey>> = {
  "site.openRecent": "diagnostics.name.command.openRecent",
  "page.goto": "diagnostics.name.command.goToPage",
  "help.page": "diagnostics.name.command.helpPage",
  "add.item": "diagnostics.name.command.addItem",
};

function wordsOf(
  field: DiagnosticCount,
  name: string,
  commandLabel: (id: string) => string | undefined,
): string | undefined {
  // A key made from the name, when the catalogue has it.
  const keyed = (key: string) => (isMessageKey(key) ? t(key) : undefined);
  switch (field) {
    case "sites.started":
      return keyed(`diagnostics.name.start.${name}`);
    case "sites.templates":
      return (TEMPLATE_IDS as readonly string[]).includes(name)
        ? keyed(`template.${name}.name`)
        : undefined;
    case "sites.published":
      return keyed(`diagnostics.name.host.${name}`);
    case "quickStart.created":
    case "quickStart.cancelled":
      return (QUICK_START_STEPS as readonly string[]).includes(name)
        ? keyed(`quickStart.step.${name}`)
        : undefined;
    case "tour.closedAt":
      // Counted from 0; people count from 1.
      return /^\d+$/.test(name)
        ? t("diagnostics.name.tourStep", { step: Number(name) + 1 })
        : undefined;
    case "used.commands": {
      const label = commandLabel(name);
      if (label !== undefined) return label;
      const family = COMMAND_FAMILIES.find((each) => each === name);
      if (family !== undefined) return t(FAMILY_WORDS[family]);
      // Not registered now (Advanced mode's, or another version's): its area's words.
      return keyed(`diagnostics.name.commandArea.${name.split(".")[0] ?? ""}`);
    }
    case "used.added":
      // Webforge's own components only: the summary never names a site's own (#2158), which is
      // the person's content.
      return name === "shared" ? t("diagnostics.name.sharedSection") : CATALOGUE[name]?.label;
    case "failures.export":
    case "failures.publish":
    case "failures.save":
    case "failures.files":
      return keyed(`diagnostics.name.failure.${name}`);
    case "siteCheck.must":
    case "siteCheck.should":
    case "siteCheck.tip":
      return keyed(`siteCheck.rule.${name}`);
    case "aiApps.apps":
      return AI_CLIENTS.find((client) => client.id === name)?.label();
    case "aiApps.tools":
    case "assistant.tools":
      return keyed(`diagnostics.name.tool.${name}`);
    case "aiApps.outcomes":
    case "assistant.toolStates":
      return keyed(`diagnostics.name.outcome.${name}`);
    case "assistant.messages":
      return keyed(`diagnostics.name.message.${name}`);
    default:
      return undefined;
  }
}
