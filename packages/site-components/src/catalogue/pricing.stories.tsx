import type { Meta, StoryObj } from "@storybook/react-vite";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Pricing",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A cleaner's three plans, the middle one highlighted. */
const PLANS = [
  { name: "One-off clean", price: "£45", period: "a visit", featured: false },
  { name: "Fortnightly", price: "£38", period: "a visit", featured: true },
  { name: "Weekly", price: "£32", period: "a visit", featured: false },
].map((plan, index) => ({
  type: "PricingPlan",
  props: {
    id: `pricing-plan-${index}`,
    ...plan,
    details: "<p>Kitchen, bathroom and floors, with our own products.</p>",
    buttonLabel: "Book now",
    link: { kind: "page", pageId: "home" },
  },
}));

/** The Pricing section in `variant`. */
const pricing = (variant: string): Story => ({
  args: {
    nodes: [
      {
        type: "Pricing",
        props: {
          id: `pricing-${variant}`,
          title: "Prices",
          text: "<p>Simple prices, no surprises.</p>",
          items: PLANS,
          variant,
        },
      },
    ],
  },
});

/** Cards side by side. */
export const Cards: Story = pricing("cards");

/** A price list, one plan to a row. */
export const PriceList: Story = pricing("list");

/** Two plans: centred, each as wide as one of three (#1372). */
export const TwoPlans: Story = {
  args: {
    nodes: [
      {
        type: "Pricing",
        props: {
          id: "pricing-two",
          title: "Prices",
          text: "<p>Simple prices, no surprises.</p>",
          items: PLANS.slice(0, 2),
          variant: "cards",
        },
      },
    ],
  },
};

/** What a plan includes, in the lists the options draw: a list in a list, and one in a numbered list. */
const LISTS = [
  "<p>Every visit:</p><ul><li><p>Kitchen and bathroom</p></li><li><p>Floors and stairs, the skirting boards included</p>",
  "<ul><li><p>Mopped or hoovered</p></li></ul></li><li><p><strong>Windows</strong> inside</p></li></ul>",
  "<ol><li><p>We look round</p><ul><li><p>For free</p></li></ul></li><li><p>We agree a day</p></li></ol>",
].join("");
const SHORT_LIST =
  "<ul><li><p>Kitchen</p></li><li><p>Bathroom</p></li><li><p>Floors</p></li><li><p>Stairs</p></li><li><p>Windows inside</p></li></ul>";

/** A section with `props`, and the three plans with `own` on each, in turn. */
const withOptions = (
  props: Readonly<Record<string, unknown>>,
  ...own: readonly Readonly<Record<string, unknown>>[]
) => {
  const id = `pricing-${Object.values(props).join("-")}`;
  return {
    type: "Pricing",
    props: {
      id,
      title: "Prices",
      text: "<p>Simple prices, no surprises.</p>",
      variant: "cards",
      ...props,
      items: own.map((each, index) => ({
        type: "PricingPlan",
        props: {
          ...PLANS[index]?.props,
          details: SHORT_LIST,
          badge: "Most popular",
          ...each,
          id: `${id}-${index}`,
        },
      })),
    },
  };
};
const story = (...nodes: ReturnType<typeof withOptions>[]): Story => ({ args: { nodes } });
const LAYOUTS = ["cards", "list"] as const;
const each = (
  props: Readonly<Record<string, unknown>>,
  ...own: readonly Readonly<Record<string, unknown>>[]
) => story(...LAYOUTS.map((variant) => withOptions({ variant, ...props }, ...own)));

const PHOTO = { mediaId: "landscape" };
/** Every option of a plan's. */
const ALL = [
  { image: PHOTO, description: "A deep clean before you move in or out." },
  { image: PHOTO, description: "Most homes choose this one." },
  { image: PHOTO, description: "For busy families and offices." },
] as const;
const EVERYTHING = {
  listStyle: "ticks",
  highlightStyle: "reversed",
  planNote: "Prices include VAT and our own products.",
};

/** Ticks for bullets, in lists in lists and beside other text; a numbered list keeps its numbers (#1589). */
export const Ticks: Story = each({ listStyle: "ticks" }, { details: LISTS }, {}, {});

/**
 * One plan as wide as the section, its details beside its price, or the whole width without any; on
 * Mobile, a card as any other (#1589).
 */
export const OnePlanWide: Story = story(
  withOptions({ onePlanWide: true, listStyle: "ticks" }, { ...ALL[0], details: SHORT_LIST }),
  withOptions({ onePlanWide: true, listStyle: "bullets" }, { ...ALL[0], details: "<p></p>" }),
);

/** The highlighted plan in reversed colours (#1592). */
export const HighlightReversed: Story = each({ highlightStyle: "reversed" }, {}, {}, {});

/** In a Reversed section, the highlighted plan in the page's colours (#1592). */
export const HighlightInReversed: Story = each(
  { highlightStyle: "reversed", colors: "inverse" },
  {},
  {},
  {},
);

/** An icon for a plan, or an image (#1593). */
export const IconsAndImages: Story = each({}, { icon: "house" }, { image: PHOTO }, {});

/** A description for each plan (#1590), and a note under them all (#1591). */
export const DescriptionsAndNote: Story = each(
  { planNote: EVERYTHING.planNote },
  { description: ALL[0].description },
  { description: ALL[1].description },
  {},
);

/** Every option at once. */
export const Everything: Story = each(EVERYTHING, ...ALL);

/** Every option at once, in a Reversed section. */
export const EverythingReversed: Story = each({ ...EVERYTHING, colors: "inverse" }, ...ALL);

/** Over a picture: the marks and small lines in the text's colour, but on the reversed plan. */
export const OverAPicture: Story = each(
  { ...EVERYTHING, backgroundImage: PHOTO, overlay: "70", overlayColor: "neutral" },
  { icon: "house", description: ALL[0].description },
  { icon: "house", description: ALL[1].description },
  { icon: "house" },
);

/** On a Background of the section's own, a brand mark could be lost: they're in the text's colour. */
export const OnABrandColour: Story = story(
  ...(["primary", "secondary", "neutral"] as const).map((lookBackground) =>
    withOptions(
      { ...EVERYTHING, lookBackground, lookColor: `${lookBackground}-100` },
      { icon: "house" },
      { icon: "house" },
      { icon: "house" },
    ),
  ),
);

/**
 * Plans that take turns in the theme's three colours, with everything a plan can have; the
 * highlighted one keeps its own style, and the next takes the next colour (#1571).
 */
export const CardsTakingTurns: Story = story(
  withOptions(
    { cardColors: "turns", listStyle: "ticks" },
    { icon: "house", description: "A deep clean before you move in or out." },
    { icon: "sparkles", description: "Most homes choose this one." },
    { icon: "building", description: "For busy families and offices." },
  ),
);
