import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-optional-site-wide.grit", import.meta.url));

/**
 * Each probe: the lines of a module, and whether the plugin refuses them. First `siteWide` made
 * optional, then its absence tested, then `siteWide?.` and a confirmation made here; then what it
 * leaves alone: a required `siteWide` of each shape, its plain use, and other values tested.
 */
const PROBES: GritProbes = [
  [["type Deps = { readonly siteWide?: SiteWide };"], true],
  [["type Deps = { siteWide?: SiteWide | undefined };"], true],
  [["type Deps = { readonly siteWide: SiteWide | undefined };"], true],
  [["type Deps = { readonly siteWide: undefined | SiteWide };"], true],
  [["const run = (siteWide?: SiteWide) => siteWide;"], true],
  [["const run = (siteWide: SiteWide | undefined) => siteWide;"], true],
  [["const run = (siteWide: undefined | SiteWide) => siteWide;"], true],
  [["const run = (siteWide: SiteWide = fallback) => siteWide;"], true],
  [["const run = (siteWide = fallback) => siteWide;"], true],
  [["const run = ({ siteWide = fallback }: Partial<{ siteWide: SiteWide }>) => siteWide;"], true],
  [["class Panel { siteWide?: SiteWide; }"], true],
  [["class Panel { readonly siteWide: SiteWide | undefined = undefined; }"], true],
  [["if (siteWide) return;"], true],
  [["if (!siteWide) return;"], true],
  [["if (asks.siteWide) return;"], true],
  [["if (!asks.siteWide) return;"], true],
  [["const asked = siteWide ? 1 : 2;"], true],
  [["const asked = asks.siteWide ? 1 : 2;"], true],
  [["const confirm = siteWide ?? fallback;"], true],
  [["const confirm = fallback ?? siteWide;"], true],
  [["const go = siteWide && ready;"], true],
  [["const go = ready && siteWide && question;"], true],
  [["const go = siteWide || fallback;"], true],
  [["if (siteWide === undefined) return;"], true],
  [["if (asks.siteWide !== undefined) return;"], true],
  [["if (undefined === siteWide) return;"], true],
  [["if (siteWide == null) return;"], true],
  [['if (typeof siteWide === "undefined") return;'], true],
  [['if ("undefined" === typeof siteWide) return;'], true],
  [["await siteWide?.confirmSiteWide(question);"], true],
  [["siteWide?.confirmSiteWide(question);"], true],
  [["await asks.siteWide?.confirmSiteWide(question);"], true],
  [["const confirm = createSiteWideConfirm();"], true],
  [["type Deps = { readonly siteWide: SiteWide };"], false],
  [["type Deps = { readonly siteWide: (question: object) => Promise<boolean> };"], false],
  [
    [
      "type Deps = { readonly siteWide: { confirm(question: object): Promise<boolean | undefined> } };",
    ],
    false,
  ],
  [['type Deps = { readonly siteWide: Pick<SiteWide, "confirmSiteWide"> };'], false],
  [["const run = (siteWide: SiteWide) => siteWide;"], false],
  [["const run = (siteWide: (question: object) => Promise<boolean>) => siteWide;"], false],
  [["const run = ({ siteWide }: { siteWide: SiteWide }) => siteWide;"], false],
  [
    ["class Panel { constructor(readonly other: SiteWide) {} siteWide: SiteWide = fallback; }"],
    false,
  ],
  [["await siteWide.confirmSiteWide(question);"], false],
  [["await asks.siteWide.confirmSiteWide(question);"], false],
  [["const go = ready && (await siteWide.confirmSiteWide(question));"], false],
  [["if (await siteWide.confirmSiteWide(question)) return;"], false],
  [["const asked = (await siteWide.confirmSiteWide(question)) ? 1 : 2;"], false],
  [["type Other = { readonly flush?: () => void };"], false],
  [["if (question === undefined) return;"], false],
  [["const shown = !question;"], false],
  [["const either = fallback ?? question;"], false],
  [["if (ready) return;"], false],
  [["const go = !siteWide && ready;"], true],
  [["const asked = !siteWide ? 1 : 2;"], true],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type SiteWide = { confirmSiteWide(question: object): Promise<boolean> };",
  "declare const siteWide: SiteWide, asks: { siteWide: SiteWide }, question: object, fallback: SiteWide, ready: boolean;",
  "declare function createSiteWideConfirm(): SiteWide;",
  "export {};",
];

const folder = tempDirForFile("optional-site-wide-");

describe("the Biome plugin against an optional siteWide in the renderer (#2011)", () => {
  it("refuses siteWide made optional, tested for, or created outside the window's own", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
