import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over every probe, seconds alone and
// several times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-branded-id-cast.grit", import.meta.url));

/** Each probe: a cast, and whether the plugin refuses it (each is returned from a function). */
const PROBES: readonly (readonly [string, boolean])[] = [
  ["raw as PageId", true],
  ["raw as MediaId", true],
  ["raw as PageId | undefined", true],
  ["[raw] as readonly SharedSectionId[]", true],
  ["entries as [CollectionId, Page][]", true],
  ["record as Record<ThemeId, Page>", true],
  ["raw as keyof SiteDoc", true],
  // keyof SiteDoc anywhere in the cast's type (#2482), as the branded ids are.
  ["raw as Array<keyof SiteDoc>", true],
  ["raw as string | keyof SiteDoc", true],
  ['raw as undefined | keyof SiteDoc["pages"]', true],
  ["raw as [string, keyof SiteDoc]", true],
  ["raw as (keyof SiteDoc)[]", true],
  ['raw as Record<keyof SiteDoc["pages"], Page>', true],
  ["raw as keyof  SiteDoc", true],
  ["raw as keyofSiteDoc", false],
  ["raw as keyof SiteDocs", false],
  ["raw as string", false],
  ["record as Record<string, Page>", false],
  ["raw as PageIdLike", false],
  // A record indexed by a key cast to never (#1968), in brackets too; not a cast to never alone.
  ["record[raw as never]", true],
  ["record[(raw as never)]", true],
  ["record[raw]", false],
  ["raw as never", false],
];

const folder = tempDirForFile("branded-id-cast-");

describe("the Biome plugin against casts to branded ids (R10, #989)", () => {
  it("refuses a cast whose type names one, in a union, an array, a tuple or a record too", () => {
    const probes: GritProbes = PROBES.map(([cast, refused]) => [[`return ${cast};`], refused]);

    expect(reportedProbes(plugin, probes, [], folder)).toEqual(refusedProbes(probes));
  }, 30_000);
});
