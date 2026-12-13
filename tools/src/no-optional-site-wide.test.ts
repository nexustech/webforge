import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-optional-site-wide.grit", import.meta.url));

/** Each probe: the lines of a module, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  [["type Deps = { readonly siteWide?: SiteWide };"], true],
  [["type Deps = { siteWide?: SiteWide | undefined };"], true],
  [["const run = (siteWide?: SiteWide) => siteWide;"], true],
  [["if (siteWide === undefined) return;"], true],
  [["if (asks.siteWide !== undefined) await asks.siteWide.confirmSiteWide(question);"], true],
  [["if (undefined === siteWide) return;"], true],
  [["await siteWide?.confirmSiteWide(question);"], true],
  [["await asks.siteWide?.confirmSiteWide(question);"], true],
  [["const confirm = createSiteWideConfirm();"], true],
  [["type Deps = { readonly siteWide: SiteWide | undefined };"], true],
  [["const run = (siteWide: SiteWide = { confirmSiteWide: async () => true }) => siteWide;"], true],
  [["if (!siteWide) return;"], true],
  [["if (!asks.siteWide) return;"], true],
  [["const confirm = siteWide ?? fallback;"], true],
  [["const asked = siteWide && (await siteWide.confirmSiteWide(question));"], true],
  [["if (siteWide == null) return;"], true],
  [["siteWide?.confirmSiteWide(question);"], true],
  [["type Deps = { readonly siteWide: SiteWide };"], false],
  [["const run = (siteWide: SiteWide) => siteWide;"], false],
  [["await siteWide.confirmSiteWide(question);"], false],
  [["await asks.siteWide.confirmSiteWide(question);"], false],
  [["type Other = { readonly flush?: () => void };"], false],
  [["if (question === undefined) return;"], false],
  [["const shown = !question;"], false],
  [["const confirm = fallback ?? siteWide;"], false],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type SiteWide = { confirmSiteWide(question: object): Promise<boolean> };",
  "declare const siteWide: SiteWide, asks: { siteWide: SiteWide }, question: object, fallback: SiteWide;",
  "declare function createSiteWideConfirm(): SiteWide;",
  "export {};",
];

const folder = tempDirForFile("optional-site-wide-");

describe("the Biome plugin against an optional siteWide in the renderer (#2011)", () => {
  it("refuses siteWide made optional, tested for, or created outside the window's own", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
