import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { type SiteDoc, STYLE_BRIEF_MAX } from "@webforge/model";
import { starterSite } from "../../shared/starter-site.js";
import { scrollToTop } from "../testing/stories.js";
import { SiteSettingsDialog } from "./SiteSettingsDialog.js";

/** A bakery's site with some settings filled in. */
function bakery(): SiteDoc {
  const site = starterSite();
  site.settings.general = {
    name: "Rosa's Bakery",
    description: "Fresh bread in Hightown",
    language: "en-GB",
    // A bakery, more precisely than food and drink (3.15, SEO-1).
    businessType: "food",
    businessKind: "Bakery",
  };
  site.settings.contact = {
    email: "hello@rosasbakery.co.uk",
    phone: "+44 1234 567890",
    address: "1 High Street, Hightown",
    openingHours: [{ days: ["tue", "wed", "thu", "fri"], opens: "07:00", closes: "15:00" }],
    openingHoursNote: "Closed on bank holidays",
  };
  site.settings.social.profiles = [{ network: "instagram", url: "https://instagram.com/rosas" }];
  return site;
}

const meta = {
  title: "Dialogs/SiteSettings",
  component: SiteSettingsDialog,
  tags: ["full-window"],
  args: { open: true, site: bakery(), onSave: () => undefined, onCancel: () => undefined },
} satisfies Meta<typeof SiteSettingsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** General: name, description, language, icon and the business type. */
export const General: Story = {};

/**
 * General for a German site with two labels in the owner's own words (6.12, CC-1): the language
 * by name, and *Labels on your site* below the switches, scrolled to.
 */
export const LabelsOnYourSite: Story = {
  args: {
    site: (() => {
      const site = bakery();
      site.settings.general = {
        ...site.settings.general,
        language: "de-AT",
        labels: { "siteText.menu": "Speisekarte", "siteText.backToTop": "Ganz nach oben" },
      };
      return site;
    })(),
  },
  // The list is below the AI switches: scrolled to, as the owner would.
  play: async ({ canvasElement }) => {
    const heading = [
      ...canvasElement.ownerDocument.querySelectorAll<HTMLElement>("[role=dialog] *"),
    ].find(
      (each) => each.childElementCount === 0 && each.textContent === t("site.settings.labels"),
    );
    if (heading === undefined) throw new Error("No Labels on your site");
    await scrollToTop(heading);
  },
};

/** A site's style brief, as the quick start keeps it (AS-1, 5.54), under its description. */
export const StyleBrief: Story = {
  args: {
    site: (() => {
      const site = bakery();
      site.settings.general = {
        ...site.settings.general,
        styleBrief:
          "Warm and calm, like the shop: cream and soft browns. For families in Leeds and the people who stop for coffee on the way to work. Nothing loud, no neon, no stock photos of models.",
      };
      return site;
    })(),
  },
};

/** A style brief near its limit: the count under it says how much is used (UI rules §9.1). */
export const StyleBriefNearItsLimit: Story = {
  args: {
    site: (() => {
      const site = bakery();
      const line = "Warm and calm, for families; cream and soft browns, nothing loud. ";
      site.settings.general = {
        ...site.settings.general,
        styleBrief: line.repeat(Math.ceil((STYLE_BRIEF_MAX * 0.9) / line.length)).trim(),
      };
      return site;
    })(),
  },
};

/** Contact details and opening hours. */
export const Contact: Story = { args: { initialSection: "contact" } };

/** Social profiles and the share image. */
export const Social: Story = { args: { initialSection: "social" } };

/**
 * Search engines: the switches, the verification codes (3.15), and an old address kept working
 * (#862).
 */
export const SearchEngines: Story = {
  args: {
    initialSection: "search",
    site: (() => {
      const site = bakery();
      site.settings.search.verification = { google: "abcDEF123_-xyzVerification" };
      site.settings.search.keptAddresses = [{ from: "welcome.html", page: site.homePageId }];
      return site;
    })(),
  },
};
