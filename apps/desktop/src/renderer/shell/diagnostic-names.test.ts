import { AI_TOOLS } from "@webforge/commands";
import { t } from "@webforge/i18n";
import { SITE_CHECK_RULES } from "@webforge/site-check";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { EXTRA_LABEL, EXTRA_TYPE } from "@webforge/site-components/testing";
import { TEMPLATE_IDS } from "@webforge/templates";
import { describe, expect, it } from "vitest";
import { AI_CLIENT_IDS } from "../../shared/ai-clients/index.js";
import type { DiagnosticCount } from "../../shared/diagnostic-counts.js";
import { ASSISTANT_ERRORS } from "../../shared/ipc/assistant.js";
import { COMMIT_FAILURES } from "../../shared/ipc/project.js";
import { PUBLISH_FAILURE_REASONS } from "../../shared/ipc/publish.js";
import { EXPORT_FAILURES } from "../../shared/ipc/site.js";
import {
  AI_OUTCOMES,
  ASSISTANT_TOOL_STATES,
  FILE_FAILURES,
  HOST_KINDS,
  QUICK_START_STEPS,
  SITE_STARTS,
  TOUR_STEPS_MAX,
  USAGE_COMMANDS,
} from "../../shared/usage.js";
import { nameWords } from "./diagnostic-names.js";

/**
 * Every name the usage summary counts by, for each count (#1447): the same lists main counts from
 * (`main/usage/usage-summary.ts`), so a name added to one without words fails here.
 */
const NAMES: readonly (readonly [DiagnosticCount, readonly string[]])[] = [
  ["sites.started", SITE_STARTS],
  ["sites.templates", TEMPLATE_IDS],
  ["sites.published", HOST_KINDS],
  ["quickStart.created", QUICK_START_STEPS],
  ["quickStart.cancelled", QUICK_START_STEPS],
  ["tour.closedAt", Array.from({ length: TOUR_STEPS_MAX }, (_, step) => String(step))],
  // With no command registered: each falls back to its family's or its area's words.
  ["used.commands", USAGE_COMMANDS],
  ["used.added", [...Object.keys(CATALOGUE), "shared", "custom"]],
  ["failures.export", EXPORT_FAILURES],
  ["failures.publish", PUBLISH_FAILURE_REASONS],
  ["failures.save", COMMIT_FAILURES],
  ["failures.files", FILE_FAILURES],
  ["siteCheck.must", SITE_CHECK_RULES.map((rule) => rule.id)],
  ["aiApps.apps", AI_CLIENT_IDS],
  ["aiApps.tools", AI_TOOLS.map((tool) => tool.name)],
  ["aiApps.outcomes", AI_OUTCOMES],
  ["assistant.messages", ["sending", ...ASSISTANT_ERRORS]],
  ["assistant.tools", AI_TOOLS.map((tool) => tool.name)],
  ["assistant.toolStates", ASSISTANT_TOOL_STATES],
];

/** A stored name, not words: `quickStart`, `cafe`, `no-site`, `site.new`. */
const IDENTIFIER = /^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+$|^[a-z0-9]+(?:-[a-z0-9]+)*$|[a-z]\.[a-z]/;

describe("Help › Diagnostics…'s names in words (#1447)", () => {
  it.each(NAMES)("words every name of %s as the app does, never as stored", (field, names) => {
    expect(names.length, field).toBeGreaterThan(0);
    for (const name of names) {
      const words = nameWords(field, name);
      expect(words, `${field} › ${name}`).not.toBe(t("diagnostics.name.unknown"));
      expect(words, `${field} › ${name}`).not.toMatch(IDENTIFIER);
    }
  });

  it("names a registered command by its label, and one it doesn't know by its area", () => {
    const labels: Readonly<Record<string, string>> = { "site.new": "New Site…" };
    const label = (id: string) => labels[id];
    expect(nameWords("used.commands", "site.new", label)).toBe("New Site…");
    // Not registered now: its area's words.
    expect(nameWords("used.commands", "site.somethingElse", label)).toBe(
      t("diagnostics.name.commandArea.site"),
    );
    // A family, counted under its name.
    expect(nameWords("used.commands", "page.goto", label)).toBe(
      t("diagnostics.name.command.goToPage"),
    );
  });

  it("says a name this version doesn't list is one, never its id", () => {
    expect(nameWords("sites.templates", "bakery-2027")).toBe(t("diagnostics.name.unknown"));
    expect(nameWords("siteCheck.tip", "someNewRule")).toBe(t("diagnostics.name.unknown"));
    expect(nameWords("used.commands", "robots.dance")).toBe(t("diagnostics.name.unknown"));
    expect(nameWords("tour.closedAt", "2")).toBe("Step 3");
  });

  it("names Webforge's own components, never a site's own (#2158)", () => {
    expect(nameWords("used.added", "Hero")).toBe(CATALOGUE.Hero?.label);
    expect(nameWords("used.added", EXTRA_TYPE)).toBe(t("diagnostics.name.unknown"));
    expect(nameWords("used.added", EXTRA_TYPE)).not.toContain(EXTRA_LABEL);
  });
});
