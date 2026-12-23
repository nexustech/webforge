import type { SiteDoc } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { blockingCount, checkSite } from "./check.js";
import { publishGate } from "./publish-gate.js";

/** `site` with a web address in Site Settings. */
const addressed = (site: SiteDoc): SiteDoc => ({
  ...site,
  settings: { ...site.settings, address: { url: "https://rosas.example" } },
});

describe("publishGate (ADR 0018 §4)", () => {
  it("counts what must be fixed to publish: stricter than an export", () => {
    const site = testSite();
    const exportBlocks = blockingCount(checkSite({ site, catalogue: CATALOGUE }, "export"));

    // No web address: only a tip for an export, a Must fix to publish.
    expect(publishGate(site, CATALOGUE)).toBeGreaterThan(exportBlocks);
    expect(publishGate(site, CATALOGUE) - publishGate(addressed(site), CATALOGUE)).toBe(1);
  });

  it("allows an allowed external address only once the owner confirmed the list (#649)", () => {
    const widget = testNode("CustomCode", "widget", {
      code: '<script src="https://cdn.example.com/widget.js"></script>',
    });
    const base = addressed(testSite([widget]));
    const site: SiteDoc = {
      ...base,
      settings: { ...base.settings, allowedExternalUrls: ["https://cdn.example.com/"] },
    };

    expect(
      publishGate(site, CATALOGUE) - publishGate(site, CATALOGUE, { allowListConfirmed: true }),
    ).toBe(1);
  });

  it("checks the site's own components with the catalogue it's given (#2158)", () => {
    // A component of the site's own that draws its code as Custom Code does (ADR 0028).
    const own = CATALOGUE.CustomCode;
    if (own === undefined) throw new Error("No Custom Code");
    const widget = testNode("OwnWidget", "widget", {
      code: '<script src="https://cdn.example.com/widget.js"></script>',
    });
    const site = addressed(testSite([widget]));

    // Webforge's own list doesn't know it, so it finds nothing; the site's finds its address.
    expect(publishGate(site, { ...CATALOGUE, OwnWidget: own }) - publishGate(site, CATALOGUE)).toBe(
      1,
    );
  });
});
