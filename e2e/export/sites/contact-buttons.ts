import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's home and About pages with Contact buttons after the Footer
 * and the consent banner on (6.16d).
 */
export const CONTACT_BUTTONS_SITE: FixtureSite = {
  title: "export a site with Contact buttons after the Footer (6.16d)",
  dir: siteDir("contact-buttons"),
  async build() {
    const sample = sampleSite();
    // Its pages without their files, through the pipeline alone: only the buttons and the Footer's
    // last link, Cookie settings with the banner on (#539), matter here.
    const buttons: NodeDoc = {
      type: "ContactButtons",
      props: {
        id: "contact-buttons",
        call: true,
        phone: "01632 960123",
        whatsapp: false,
        whatsappNumber: "",
        email: true,
        emailAddress: "hello@example.com",
        padding: { top: "none", bottom: "none" },
        contentWidth: "full",
      },
    };
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        layout: { ...sample.layout, footer: [...sample.layout.footer, buttons] },
        analytics: { measurementId: "G-ABC123DEF4", consentBanner: true },
      },
      CONTACT_BUTTONS_SITE.dir,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
  },
};
