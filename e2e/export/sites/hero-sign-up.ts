import { expect } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * Each Hero on the page, by its title: every layout, the narrowest column with a name too, and two
 * centred ones whose button hasn't room beside its boxes.
 */
export const SIGN_UPS = {
  "Beside the image": { variant: "split" },
  "Beside a filled half": { variant: "split", imageFit: "half", askName: true },
  "Above the image": { variant: "centred" },
  "On the image": { variant: "background" },
  "On an inset image": { variant: "background", imageFit: "inset" },
  "Text only": { variant: "minimal", alignment: "left" },
  "Centred in a filled half": {
    variant: "split",
    imageFit: "half",
    alignment: "center",
    askName: true,
  },
  "Centred with a long button": {
    variant: "minimal",
    alignment: "center",
    askName: true,
    signUpLabel: "Join the waiting list for spring",
  },
} as const;

/** A Call to action beside its text, without a note under its button and with one (#1585). */
export const CALLS = { "Without a note": "", "With a note": "We reply within a day." } as const;

/** Their button's words, longer than the note's column is wide. */
export const CALL_LABEL = "Book your free consultation";

/** The consent line under each. */
export const CONSENT = "One email a month. Unsubscribe at any time.";

/** A page of Heroes that each end in an email sign-up (#1637), the site's only forms, and calls. */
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
    const calls = Object.entries(CALLS).map(([title, buttonNote], at) =>
      testNode("CallToAction", `call-${at}`, {
        title,
        variant: "split",
        text: "Tell us what you'd like.",
        buttonLabel: CALL_LABEL,
        buttonLink: { kind: "url", href: "https://bookings.example/" },
        buttonNote,
      }),
    );
    const pages = await exportThroughPipeline(
      {
        ...sample,
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content: [...content, ...calls] } }],
      },
      dir,
    );
    expect(pages).toContain("index.html");
  },
};
