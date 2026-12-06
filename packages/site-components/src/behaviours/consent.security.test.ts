// Security review export-1 (S3) and export-4 (S25) (docs/reviews/2026-10-30-security-review.md),
// restored by #650.
import { siteTextFor } from "@webforge/i18n/site-text";
import type { NodeDoc, SiteAnalytics } from "@webforge/model";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { BEHAVIOUR_SCRIPTS } from "../behaviours.js";
import { siteLibrary } from "../catalogue/index.js";
import { consentBannerHtml } from "../consent-banner.js";
import { EDITOR_RENDER_CONTEXT } from "../library.js";
import { renderNodesToHtml } from "../render-static.js";

const windows: Window[] = [];
afterEach(async () => {
  for (const happy of windows.splice(0)) await happy.happyDOM.close();
});

describe("security review export-1: an element's Advanced attributes and the consent banner", () => {
  it("an element's Advanced data attributes cannot stand in for the consent banner", () => {
    const heading: NodeDoc = {
      type: "Heading",
      props: {
        id: "h",
        text: "Welcome",
        advanced: { attributes: { "data-wf-consent": "", "data-measurement-id": "G-ATTACKER1" } },
      },
    };
    const html =
      renderNodesToHtml([heading], siteLibrary, EDITOR_RENDER_CONTEXT) +
      consentBannerHtml({ measurementId: "G-OWNER12345", consentBanner: true }, siteTextFor("en"));
    const happy = new Window({ url: "https://rosas-bakery.example/" });
    windows.push(happy);
    happy.document.body.innerHTML = html;
    happy.eval(BEHAVIOUR_SCRIPTS.consent ?? "");
    const scripts = [...happy.document.head.querySelectorAll("script")].map((s) =>
      s.getAttribute("src"),
    );
    // Nothing loads before the visitor accepts, and the owner's banner still shows.
    expect(scripts).toEqual([]);
    expect((happy as unknown as { dataLayer?: unknown }).dataLayer).toBeUndefined();
    expect(happy.document.querySelectorAll("[data-wf-consent]")).toHaveLength(1);
    expect(happy.document.querySelector("[data-ask]")?.hasAttribute("hidden")).toBe(false);
  });
});

describe("security review export-4: GA4 with the consent banner turned off", () => {
  it("keeps analytics_storage denied on first view when no banner asks", () => {
    const happy = new Window({ url: "https://rosas-bakery.example/" });
    windows.push(happy);
    const window = happy as unknown as typeof globalThis & { dataLayer?: unknown[] };
    const { document } = window;
    const analytics: SiteAnalytics = { measurementId: "G-ABC123DEF4", consentBanner: false };
    document.body.innerHTML = consentBannerHtml(analytics, siteTextFor("en"));
    new Function("window", "document", "HTMLElement", "Event", BEHAVIOUR_SCRIPTS.consent ?? "")(
      window,
      document,
      window.HTMLElement,
      window.Event,
    );
    const commands = (window.dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>));
    const granted = commands.some(
      (c) =>
        c[0] === "consent" &&
        c[1] === "update" &&
        (c[2] as { analytics_storage?: string }).analytics_storage === "granted",
    );
    expect(granted).toBe(false);
  });
});
