import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason, t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import { teamComponent, testNode, testSite } from "@webforge/model/testing";
import {
  BUILT_PAGE_RULES,
  type CheckReport,
  checkSite,
  type Finding,
  type RuleResult,
  type SearchGuide,
  SITE_CHECK_RULES,
} from "@webforge/site-check";
import {
  type ComponentLibrary,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";
import { CATALOGUE, type Catalogue, catalogueWith } from "@webforge/site-components/catalogue-data";
import type { ComponentProps } from "react";
import { dateTime } from "../editor/date-time.js";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { describeDetail, describePlace } from "./describe.js";
import { type PageSizesShown, SiteCheckPanel } from "./SiteCheckPanel.js";

const TEAM = teamComponent();

const at = (key: string): Finding => ({ key, place: { kind: "address" } });
const guide = (key: SearchGuide): Finding => ({ key, place: { kind: "guide", guide: key } });

/** *Being found*'s rules (3.17): a description to write, two pages alike, a page's headings. */
const FOUND: readonly RuleResult[] = [
  { rule: "searchHidden", level: "tip", group: "found", findings: [], ignored: 0 },
  { rule: "webAddress", level: "should", group: "found", findings: [at("address")], ignored: 0 },
  {
    rule: "pageDescriptions",
    level: "should",
    group: "found",
    findings: [at("prices")],
    ignored: 0,
  },
  {
    rule: "sameTitles",
    level: "should",
    group: "found",
    findings: [at("cakes"), at("cakes-2")],
    ignored: 0,
  },
  { rule: "sameDescriptions", level: "should", group: "found", findings: [], ignored: 0 },
  { rule: "mainHeading", level: "tip", group: "found", findings: [at("about")], ignored: 0 },
  { rule: "businessDetails", level: "tip", group: "found", findings: [], ignored: 0 },
  // One-time tips: listed only while they have something to say.
  {
    rule: "businessProfile",
    level: "tip",
    group: "found",
    oneTime: true,
    findings: [],
    ignored: 0,
  },
  { rule: "searchConsole", level: "tip", group: "found", oneTime: true, findings: [], ignored: 0 },
];

/** Every rule, as a site with a few things to look at has them. */
const REPORT: CheckReport = {
  mode: "export",
  results: [
    { rule: "deviceNames", level: "must", findings: [at("con")], ignored: 0 },
    { rule: "homePage", level: "must", findings: [], ignored: 0 },
    { rule: "brokenLinks", level: "should", findings: [at("old-prices")], ignored: 0 },
    { rule: "placeholders", level: "should", findings: [at("hero"), at("faq")], ignored: 1 },
    { rule: "pageTitles", level: "should", findings: [], ignored: 0 },
    { rule: "missingImages", level: "should", findings: [], ignored: 0 },
    { rule: "altText", level: "should", findings: [], ignored: 0 },
    { rule: "contrast", level: "should", findings: [at("accent")], ignored: 0 },
    { rule: "largeImages", level: "should", findings: [], ignored: 0 },
    { rule: "largeFiles", level: "tip", findings: [], ignored: 0 },
    { rule: "underlinedText", level: "tip", findings: [at("note")], ignored: 0 },
    ...FOUND,
  ],
};

/** Where each story finding is, as the panel names it. */
const PLACES: Readonly<Record<string, { place: string; detail?: string }>> = {
  con: { place: "Con (con.html)" },
  "old-prices": { place: "Button on “Prices”" },
  hero: { place: "Hero on “Home”" },
  faq: { place: "Questions on “Contact us”" },
  address: { place: "Site Settings › Web address" },
  accent: { place: "Text on “About us”", detail: "2.8:1, needs 4.5:1" },
  note: { place: "Text in the Footer" },
  prices: { place: "Prices" },
  cakes: { place: "Cakes", detail: "The same as “birthday-cakes.html”" },
  "cakes-2": { place: "Birthday cakes", detail: "The same as “cakes.html”" },
  about: { place: "About us", detail: "2 main headings: keep one large Heading or Hero" },
  businessProfile: { place: "Open Google Business Profile" },
  searchConsole: { place: "Open Google Search Console" },
  hours: {
    place: "Text “Open Mon–Fri, 9am to 5pm” on “Contact us”",
    detail: "9am looks like an example",
  },
  // Named by their text, each saying why (#1449).
  review: { place: "Testimonial “Margaret” on “Home”", detail: "Saturday looks like an example" },
  "review-2": {
    place: "Testimonial “Owen” on “Home”",
    detail: "Marked as an example until you check it",
  },
  phone: {
    place: "Button on “Home”",
    detail: "+44 1632 960 123 looks like an example",
  },
};

/** Links to sections the website doesn't have, as the panel words them. */
const LINKS: Readonly<Record<string, { place: string; detail: string }>> = {
  "to-own": {
    place: "Button on “Home”",
    detail: t("siteCheck.detail.leftOutSection", { section: LONGEST_COMPONENT_NAME }),
  },
  "to-newer": { place: "Menu item Prices", detail: t("siteCheck.detail.unknownSection") },
  "to-hidden": {
    place: "Text in the Footer",
    detail: t("siteCheck.detail.unpublishedSection", { section: LONGEST_COMPONENT_NAME }),
  },
};

/** Items left out of the website, as the panel words them (#2937). */
const LEFT_OUT: Readonly<Record<string, { place: string; detail: string }>> = {
  own: {
    place: `${LONGEST_COMPONENT_NAME} on “Home”`,
    detail: t("siteCheck.detail.leftOut.looseInTable"),
  },
  empty: { place: "Price card in the Footer", detail: t("siteCheck.detail.leftOut.nothingShown") },
  newer: {
    place: "Item that can’t be shown on “Prices”",
    detail: t("siteCheck.detail.leftOut.unknown"),
  },
};

/** The rules with a *Fix* in these stories. */
const FIXES = new Set(["deviceNames", "webAddress", "pageDescriptions", "searchConsole"]);

const noop = () => undefined;

const meta = {
  title: "Panels/Site Check",
  component: SiteCheckPanel,
  args: {
    report: REPORT,
    ignored: 1,
    pageSizes: {
      results: undefined,
      checked: undefined,
      changed: false,
      notMeasured: [],
      off: undefined,
      onCheck: noop,
    },
    describe: (finding) => PLACES[finding.key] ?? { place: finding.key },
    fixFor: (rule, _finding) => (FIXES.has(rule) ? noop : undefined),
    onJump: noop,
    onIgnore: noop,
    onRestore: noop,
  },
  // In the bottom drawer's shape: wide and short.
  render: (args) => (
    <div className="h-80 w-[48rem] border border-border-strong bg-panel">
      <SiteCheckPanel {...args} />
    </div>
  ),
} satisfies Meta<typeof SiteCheckPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Something to fix, something worth fixing and a tip, each rule with its dot (SP-13). */
export const Findings: Story = {};

/**
 * *Being found* once the site has its web address (3.17): the two one-time tips, each a link to its
 * page and *Done*, beside a missing business detail.
 */
export const BeingFound: Story = {
  args: {
    ignored: 0,
    report: {
      mode: "export",
      // The rules this story is about, so they fit in the drawer.
      results: [
        { rule: "webAddress", level: "should", group: "found", findings: [], ignored: 0 },
        {
          rule: "businessDetails",
          level: "tip",
          group: "found",
          findings: [at("phone")],
          ignored: 0,
        },
        {
          rule: "businessProfile",
          level: "tip",
          group: "found",
          oneTime: true,
          findings: [guide("businessProfile")],
          ignored: 0,
        },
        {
          rule: "searchConsole",
          level: "tip",
          group: "found",
          oneTime: true,
          findings: [guide("searchConsole")],
          ignored: 0,
        },
      ],
    },
    describe: (finding) =>
      finding.key === "phone"
        ? { place: "Site Settings › Phone number" }
        : (PLACES[finding.key] ?? { place: finding.key }),
  },
};

/** A site with nothing left to fix. */
export const AllClear: Story = {
  args: {
    ignored: 0,
    report: {
      mode: "export",
      results: REPORT.results.map((result) => ({ ...result, findings: [], ignored: 0 })),
    },
  },
};

/**
 * Examples to check before publishing (#1228, WN-3): a made-up time and two sample testimonials,
 * each named by its text and saying why (#1449), with *This Is Correct* for when the example happens
 * to be right, and a sample phone number.
 */
export const Examples: Story = {
  args: {
    ignored: 0,
    report: {
      mode: "publish",
      results: [
        {
          rule: "sampleDetails",
          level: "must",
          findings: [at("hours"), at("review"), at("review-2"), at("phone")],
          ignored: 0,
        },
        { rule: "placeholders", level: "must", findings: [], ignored: 0 },
      ],
    },
    confirmFor: (rule, finding) =>
      rule === "sampleDetails" && finding.key !== "phone" ? noop : undefined,
  },
};

/** A home page with made-up details in a component's items and in two form fields' choices. */
function siteWithItems(): SiteDoc {
  const prices = Array.from({ length: 12 }, (_, index) => `£${index + 10}`).join(", ");
  const times = ["9am", "10am", "11am", "12.30pm", "2pm"];
  const field = (id: string, label: string) =>
    testNode("FormField", id, {
      kind: "select",
      label,
      options: times.map((time, index) => ({ id: `t${index}`, label: time })),
      examples: Object.fromEntries(times.map((_, index) => [`options.t${index}.label`, true])),
    });
  const site = testSite([
    testNode(TEAM.type, "team", {
      members: [
        { id: "rosa", name: "Rosa", bio: "<p>From £45, in from 9am</p>" },
        { id: "tom", name: "Tom", bio: `<p>Cakes at ${prices}</p>` },
      ],
      examples: { "members.rosa.bio": true, "members.tom.bio": true },
    }),
    testNode("Form", "form", { fields: [field("from", "From"), field("to", "To")] }),
  ]);
  site.components[TEAM.id] = TEAM;
  return site;
}

/** What `rule` finds in `site`, the examples to check unless said, as Site Check words it. */
function foundIn(
  site: SiteDoc,
  library: ComponentLibrary,
  catalogue: Catalogue,
  { rule = "sampleDetails", advanced = false } = {},
): NonNullable<Story["args"]> {
  return {
    ignored: 0,
    report: checkSite(
      { site, catalogue },
      "publish",
      undefined,
      SITE_CHECK_RULES.filter(({ id }) => id === rule),
    ),
    describe: (finding) => {
      const detail = describeDetail(finding, site, library, advanced);
      return {
        place: describePlace(finding, site, library),
        ...(detail === undefined ? {} : { detail }),
      };
    },
    confirmFor: () => (rule === "sampleDetails" ? noop : undefined),
  };
}
const ITEMS = foundIn(
  siteWithItems(),
  withStoredComponents(siteLibrary, [TEAM]),
  catalogueWith([TEAM]),
);

/** The panel in its narrowest place, a side column. */
const InSideColumn = (args: ComponentProps<typeof SiteCheckPanel>) => (
  <div className="h-[32rem] w-56 border border-border-strong bg-panel">
    <SiteCheckPanel {...args} />
  </div>
);

/**
 * Examples in lists (#2942): an item's row names each detail in it, or as many as fit and how many
 * more there are. A form field's choices share a row, which says whose they are.
 */
export const Items: Story = { args: ITEMS };

/** The same in the panel's narrowest place, a side column. */
export const ItemsNarrow: Story = {
  args: ITEMS,
  render: InSideColumn,
};

/** Prices as Café's menu has them, each marked: the most a template has in one section. */
const MENU_PRICES = [
  ...["£3.20", "£2.60", "£3.10", "£3.40", "£2.20", "£3.00", "£4.20", "£4.50", "£1", "£6.50"],
  ...["£7.50", "£8.50", "£9.50", "£3.80"],
];

/** A site whose menu's prices are all made up, and one of its Pricing section's two (#3068). */
function siteWithPrices(): SiteDoc {
  const priced = (type: string, id: string, price: string, isMarked = true) =>
    testNode(type, id, { name: id, price, ...(isMarked ? { examples: { price: true } } : {}) });
  return testSite([
    testNode("Menu", "menu", {
      title: "Our menu",
      items: MENU_PRICES.map((price, index) => priced("MenuItem", `dish-${index}`, price)),
    }),
    testNode("Pricing", "parties", {
      title: "Parties",
      items: [priced("PricingPlan", "tea", "£18", false), priced("PricingPlan", "lunch", "£24")],
    }),
  ]);
}

const PRICES = foundIn(siteWithPrices(), siteLibrary, CATALOGUE);

/** A section's made-up prices are one row, however many a menu has (#3068). */
export const Prices: Story = { args: PRICES };

/** The same in the panel's narrowest place, a side column. */
export const PricesNarrow: Story = { args: PRICES, render: InSideColumn };

/** The words {@link LINKS} has for a finding's place. */
const describeLink = ({ key }: Finding) => LINKS[key] ?? { place: key };

/**
 * Links to what a website can't have yet (#2791): one of the site's own sections, under the longest
 * name it can have, and one from a newer version.
 */
export const LinksToSectionsLeftOut: Story = {
  args: {
    ignored: 0,
    report: {
      mode: "publish",
      results: [
        {
          rule: "leftOutLinks",
          level: "must",
          findings: [at("to-own"), at("to-newer")],
          ignored: 0,
        },
      ],
    },
    describe: describeLink,
    fixFor: () => undefined,
  },
};

/** Items the website is published without, each with why (#2937). */
export const ItemsLeftOut: Story = {
  args: {
    ignored: 0,
    report: {
      mode: "publish",
      results: [
        {
          rule: "leftOut",
          level: "should",
          findings: [at("own"), at("empty"), at("newer")],
          ignored: 0,
        },
      ],
    },
    describe: ({ key }) => LEFT_OUT[key] ?? { place: key },
    fixFor: () => undefined,
  },
};

/** A link to a section set to Don't publish (#2872), under the longest name, which Fix selects. */
export const LinksToSectionsNotPublished: Story = {
  args: {
    ignored: 0,
    report: {
      mode: "publish",
      results: [
        { rule: "unpublishedLinks", level: "should", findings: [at("to-hidden")], ignored: 0 },
      ],
    },
    describe: describeLink,
    fixFor: () => noop,
  },
};

const onSmaller = (mobile: string, tablet = "theme") => ({
  $responsive: { desktop: "theme", tablet, mobile },
});
/** A site whose text is hard to read on smaller screens alone, and a title only when hovered. */
const HARD_TO_READ = testSite([
  ...[onSmaller("neutral"), onSmaller("theme", "neutral"), onSmaller("neutral", "neutral")].map(
    (lookBackground, n) =>
      testNode("Section", `section-${n}`, {
        lookBackground,
        content: [
          testNode("Text", `text-${n}`, { text: "<p>Open late</p>", lookColor: "base-content" }),
        ],
      }),
  ),
  testNode("TextSection", "story", {
    title: "Our story",
    text: "",
    lookTitleColor: "base-100",
    lookBackground: "neutral",
    lookHoverColor: onSmaller("base-200", "neutral"),
  }),
]);
const hardToRead = (advanced: boolean) =>
  foundIn(HARD_TO_READ, siteLibrary, CATALOGUE, { rule: "contrast", advanced });

/** Text that's hard to read on phones or tablets alone (#3031), and a title when hovered (#3065). */
export const ContrastByDevice: Story = { args: hardToRead(true) };

/** The same in Simple mode, without ratios, in the panel's narrowest place. */
export const ContrastByDeviceNarrow: Story = { args: hardToRead(false), render: InSideColumn };

/** *Page size on a phone* (#2286), its rules with `findings` by rule. */
const pageSizes = (
  findings: Readonly<Record<string, readonly Finding[]>> | undefined,
  rest: Partial<PageSizesShown> = {},
): PageSizesShown => ({
  results:
    findings &&
    BUILT_PAGE_RULES.map(({ id, level, group }) => ({
      rule: id,
      level,
      ...(group === undefined ? {} : { group }),
      findings: findings[id] ?? [],
      ignored: 0,
    })),
  checked: findings && dateTime("2027-01-01T15:04:00", "en-GB"),
  changed: false,
  notMeasured: [],
  off: undefined,
  onCheck: noop,
  ...rest,
});

/** The panel with nothing else to fix, so the section shows. */
const withPageSizes = (sizes: PageSizesShown) => ({
  ...AllClear.args,
  pageSizes: sizes,
  describe: (finding: Finding) => WEIGHTS[finding.key] ?? { place: finding.key },
  // Only an image can be shown: not the fonts, nor a file Custom Code loads.
  fixFor: (_rule: string, { key }: Finding) => (key === "home" ? noop : undefined),
});

/** Where each page-size finding is, as the panel words it. */
const WEIGHTS: Readonly<Record<string, { place: string; detail: string }>> = {
  home: {
    place: "Home",
    detail: t("siteCheck.detail.pageSize", {
      size: "2.4 MB",
      part: t("siteCheck.pageSize.part.picture"),
      partSize: "380 KB",
    }),
  },
  long: {
    place: "Birthday, wedding and christening cakes made to order in Leeds and Bradford since 1998",
    detail: t("siteCheck.detail.pageSize", {
      size: "1.9 MB",
      part: t("siteCheck.pageSize.part.other"),
      partSize: "1.2 MB",
    }),
  },
  fonts: {
    place: t("siteCheck.place.fonts"),
    detail: t("siteCheck.detail.fontsSize", {
      size: "468 KB",
      font: "Source Serif 4",
      fontSize: "310 KB",
    }),
  },
};
const HEAVY = {
  pageWeight: [at("home"), at("long")],
  firstView: [at("home")],
  fontsWeight: [at("fonts")],
};

/** *Page size on a phone* before a first check: what it's for, and its button. */
export const PageSizesNotChecked: Story = { args: withPageSizes(pageSizes(undefined)) };

/** With something to say of two pages, the longest title wrapped, and of the fonts. */
export const PageSizesFound: Story = {
  args: withPageSizes(pageSizes(HEAVY)),
  render: (args) => (
    <div className="h-[32rem] w-[48rem] border border-border-strong bg-panel">
      <SiteCheckPanel {...args} />
    </div>
  ),
};

/** The same in a column at the side, as narrow as it goes. */
export const PageSizesFoundNarrow: Story = {
  args: withPageSizes(pageSizes(HEAVY)),
  render: InSideColumn,
};

/** Nothing large, but the site has changed since and some items weren't measured. */
export const PageSizesChangedSince: Story = {
  args: withPageSizes(
    pageSizes(
      {},
      {
        changed: true,
        notMeasured: [t("siteCheck.pageSize.untrusted"), t("siteCheck.pageSize.leftOut")],
      },
    ),
  ),
};

/** Large, but the person ignored each tip: it doesn't say every page is fine. */
const allIgnored = pageSizes({});
export const PageSizesIgnored: Story = {
  args: {
    ...withPageSizes({
      ...allIgnored,
      results: allIgnored.results?.map((result) => ({ ...result, ignored: 1 })),
    }),
    ignored: 3,
  },
};

/** While they're being checked: the last ones stay, and the button says why it's off. */
export const PageSizesChecking: Story = {
  args: withPageSizes(pageSizes(HEAVY, { off: reason("siteCheck.pageSize.checking") })),
  render: (args) => (
    <div className="h-[32rem] w-[48rem] border border-border-strong bg-panel">
      <SiteCheckPanel {...args} />
    </div>
  ),
};

/** While an export runs: the button says why it's off. */
export const PageSizesWhileExporting: Story = {
  args: withPageSizes(pageSizes({}, { off: reason("siteCheck.pageSize.exporting") })),
};
