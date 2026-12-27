import { expect } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** Each Hero on the page, by its title: every layout, and the narrowest column with a name too. */
export const SIGN_UPS = {
  "Beside the image": { variant: "split" },
  "Beside a filled half": { variant: "split", imageFit: "half", askName: true },
  "Above the image": { variant: "centred" },
  "On the image": { variant: "background" },
  "On an inset image": { variant: "background", imageFit: "inset" },
  "Text only": { variant: "minimal", alignment: "left" },
} as const;

/** The consent line under each. */
export const CONSENT = "One email a month. Unsubscribe at any time.";

/** A page of Heroes that each end in an email sign-up (#1637), the only form on the site. */
export const HERO_SIGN_UP_SITE: FixtureSite = {
  title: "export a page of Heroes with an email sign-up (#1637)",
  dir: siteDir("hero-sign-up"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const content = Object.entries(SIGN_UPS).map(([title, props], at) =>
      testNode("Hero", `hero-${at}`, {
        title,
        text: "Hear when we open.",
        image: { mediaId: "hero-photo", alt: "" },
        under: "signup",
        action: "https://signups.example/join",
        emailName: "EMAIL",
        consent: CONSENT,
        ...props,
      }),
    );
    const pages = await exportThroughPipeline(
      { ...sample, documents: [], pages: [{ ...home, doc: { root: { props: {} }, content } }] },
      dir,
    );
    expect(pages).toContain("index.html");
  },
};
