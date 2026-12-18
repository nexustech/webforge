import { createSite, type SiteDoc } from "@webforge/model";
import type { PublishOutcome } from "../../shared/export-worker-protocol.js";

// What main's tests of publishing share (#2357): a site the publish gate lets through, and what a
// publish that went live answers.

/** A site that passes the publish gate: it has its web address. `change` makes it the test's. */
export function publishableSite(change: (site: SiteDoc) => void = () => undefined): SiteDoc {
  const site = createSite({
    name: "Rosa's",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Oops",
  });
  site.settings.address.url = "https://rosas.example";
  change(site);
  return site;
}

/** A publish that went live. */
export const LIVE: Extract<PublishOutcome, { type: "published" }> = {
  type: "published",
  url: "https://rosas.example/",
  uploaded: 12,
  unchanged: 0,
  removed: 1,
  check: "live",
  durationMs: 10,
};
