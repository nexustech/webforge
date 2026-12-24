import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatNumber, plural, t } from "@webforge/i18n";
import { type SiteDoc, STYLE_BRIEF_MAX } from "@webforge/model";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";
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

/** The bakery with a style brief (AS-1, 5.54). */
function briefed(styleBrief: string): SiteDoc {
  const site = bakery();
  site.settings.general.styleBrief = styleBrief;
  return site;
}

/** Scrolls the dialog to the element saying `words`, and no more, as the owner would. */
const scrollToWords = (canvas: HTMLElement, words: string) =>
  scrollToTop(within(canvas.ownerDocument.body).getByText(words));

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
  play: ({ canvasElement }) => scrollToWords(canvasElement, t("site.settings.labels")),
};

/** General, scrolled to the AI switches: one asks AI not to train, so the other is off (#2272). */
export const NoAiTraining: Story = {
  args: {
    site: (() => {
      const site = bakery();
      site.settings.search.askNoAiTraining = true;
      return site;
    })(),
  },
  play: ({ canvasElement }) => scrollToWords(canvasElement, t("site.settings.readableByAi")),
};

/** A site's style brief, as the quick start keeps it (AS-1, 5.54), under its description. */
export const StyleBrief: Story = {
  args: {
    site: briefed(
      "Warm and calm, like the shop: cream and soft browns. For families in Leeds and the people who stop for coffee on the way to work. Nothing loud, no neon, no stock photos of models.",
    ),
  },
  // The count shows as the text nears its limit, and moves nothing below it (#2773).
  play: async ({ canvasElement }) => {
    const dialog = within(canvasElement.ownerDocument.body);
    const named = (key: "site.settings.styleBrief" | "site.settings.language") =>
      new RegExp(`^${t(key)}`);
    const brief = dialog.getByRole("textbox", { name: named("site.settings.styleBrief") });
    const next = dialog.getByLabelText(named("site.settings.language"));
    const top = () => next.getBoundingClientRect().top - brief.getBoundingClientRect().top;
    // Opening, the dialog grows to its size, which would change what is measured.
    await waitFor(() => expect(dialog.getByRole("dialog").getAnimations()).toHaveLength(0));
    const before = top();
    const words = (brief as HTMLTextAreaElement).value;
    const near = "a".repeat(STYLE_BRIEF_MAX * 0.8);
    fireEvent.change(brief, { target: { value: near } });
    await dialog.findByText(
      plural("form.count", STYLE_BRIEF_MAX, { length: formatNumber(near.length) }),
    );
    await expect(top()).toBe(before);
    fireEvent.change(brief, { target: { value: words } });
    await waitFor(() => expect(brief).toHaveValue(words));
  },
};

/** A line of a long style brief, repeated to near its limit. */
const NEAR_LIMIT_LINE = "Warm and calm, for families; cream and soft browns, nothing loud. ";
/** The bakery with a style brief at 90% of its limit. */
const nearLimit = briefed(
  NEAR_LIMIT_LINE.repeat(Math.ceil((STYLE_BRIEF_MAX * 0.9) / NEAR_LIMIT_LINE.length)).trim(),
);

/** A style brief near its limit: the count under it says how much is used (UI rules §9.1). */
export const StyleBriefNearItsLimit: Story = {
  args: { site: nearLimit },
};

/**
 * A style brief pasted past its limit: kept whole, its count in the error's colour, and Save says
 * it's too long (UI rules §9.1, what they entered stays when there's a problem).
 */
export const StyleBriefOverItsLimit: Story = {
  args: { site: nearLimit },
  play: async ({ canvasElement }) => {
    const dialog = within(canvasElement.ownerDocument.body);
    const brief = dialog.getByRole("textbox", { name: new RegExp(t("site.settings.styleBrief")) });
    await userEvent.click(brief);
    await userEvent.paste(" Warm and calm.".repeat(20));
    await userEvent.click(dialog.getByRole("button", { name: t("settings.save") }));
    await dialog.findByText(plural("form.error.tooLong", STYLE_BRIEF_MAX));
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
