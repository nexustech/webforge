import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { expect, screen, within } from "storybook/test";
import type { RefusedFiles } from "../../shared/refused-files.js";
import type { ReportLines } from "../editor/build-report.js";
import { LONG_NAMES, LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { createPublishOutcomes, PublishOutcomeDialogs } from "./PublishOutcomeDialogs.js";
import type { LivePublish } from "./publish-flow.js";

const LIVE: LivePublish = {
  operationId: "1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f",
  url: "https://www.rosasbakery.co.uk/",
  check: "live",
  uploaded: 14,
  unchanged: 32,
  removed: 1,
  versionSaved: true,
};

/** The line for the component `name` left out of the page `page`. */
const leftOutOf = (name: string, page: string) => t("export.report.itemFaulty", { name, page });

const MANY_LEFT_OUT = {
  issues: Array.from({ length: 12 }, () => leftOutOf(LONGEST_COMPONENT_NAME, LONG_NAMES.page)),
  more: 3,
};

/** The publish's dialogs with *Your site is live* open for `live`, Site Check listing `toFix`. */
const liveState = (live: LivePublish, toFix = 0) => {
  const outcomes = createPublishOutcomes();
  outcomes.showLive(live, toFix);
  return outcomes.state;
};

/** *Your site is live* with every note it can have, and `leftOut`. */
const withEveryNote = (
  leftOut: ReportLines,
  visitors: "protected" | "unchecked" = "protected",
  more: Partial<LivePublish> = {},
) => {
  const outcomes = createPublishOutcomes();
  outcomes.showLive({ ...LIVE, check: "different", versionSaved: false, leftOut, ...more }, 15);
  outcomes.markVisitors(LIVE.operationId, visitors);
  return outcomes.state;
};

const meta = {
  title: "Dialogs/Publish outcome",
  component: PublishOutcomeDialogs,
  tags: ["full-window"],
  args: {
    state: liveState(LIVE),
    openLive: () => undefined,
    copyLink: () => undefined,
  },
} satisfies Meta<typeof PublishOutcomeDialogs>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Your site is live: its address, Open Site and Copy Link. */
export const Live: Story = {};

/** Live, with how many things Site Check still lists to fix, and a button to them (#1171). */
export const LiveWithThingsToFix: Story = {
  args: { state: liveState(LIVE, 15) },
};

/**
 * Live, but its address shows another page for now, and its version couldn't be kept: said
 * quietly, never as a failure.
 */
export const LiveWithNotes: Story = {
  args: { state: liveState({ ...LIVE, check: "different", versionSaved: false }) },
};

/** What the build left out (#2937), as Export's report says it: one of the site's own sections. */
export const LiveWithOneLeftOut: Story = {
  args: {
    state: liveState(
      { ...LIVE, leftOut: { issues: [leftOutOf("Price card", "Home")], more: 0 } },
      1,
    ),
  },
};

/** Many left out, under the longest names, and more than are listed. */
export const LiveWithManyLeftOut: Story = {
  args: {
    state: liveState({
      ...LIVE,
      leftOut: MANY_LEFT_OUT,
    }),
  },
};

/** The same in the smallest window, with every note there is: the list scrolls, not the dialog. */
export const LiveWithManyLeftOutAndNotes: Story = {
  tags: ["short-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    const list = within(dialog).getByRole("list").parentElement;
    await expect(list?.scrollHeight).toBeGreaterThan(list?.clientHeight ?? Infinity);
  },
  args: { state: withEveryNote(MANY_LEFT_OUT) },
};

/**
 * Three under the longest names, too few to scroll by themselves, with every note there is and large
 * text on a small screen: what's above the buttons scrolls, and never lies over them.
 */
export const LiveWithLargeText: Story = {
  tags: ["large-text-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    const list = within(dialog).getByRole("list");
    list.scrollIntoView({ block: "end" });
    const buttons = within(dialog).getByRole("button", { name: t("publish.live.done") });
    await expect(list.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      buttons.getBoundingClientRect().top,
    );
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
  },
  args: {
    state: withEveryNote({ issues: MANY_LEFT_OUT.issues.slice(0, 3), more: 0 }),
  },
};

const ADDRESS = "https://www.hightownplumbingandheating.co.uk/services";
/** What a host refused to remove (#3197): pages and documents by the longest names, and the rest. */
const MANY_REFUSED: RefusedFiles = {
  pages: 21,
  documents: 2,
  others: 48,
  listed: Array.from({ length: 20 }, (_, at) => ({
    address: `${ADDRESS}/boiler-servicing-repairs-and-emergency-callouts-${at + 1}.html`,
    title: LONG_NAMES.page,
  })),
};

/** Live, but the web host refused to remove a page deleted from the site (#3197). */
export const LiveWithOneRefused: Story = {
  args: {
    state: liveState({
      ...LIVE,
      removed: 0,
      refused: {
        pages: 1,
        documents: 0,
        others: 0,
        listed: [{ address: "https://www.rosasbakery.co.uk/about.html", title: "About" }],
      },
    }),
  },
};

/** The same of a page and a document under the longest names, one page with none to be found. */
export const LiveWithPagesAndDocumentsRefused: Story = {
  args: {
    state: liveState({
      ...LIVE,
      refused: {
        pages: 2,
        documents: 1,
        others: 1,
        listed: [
          ...MANY_REFUSED.listed.slice(0, 1),
          { address: `${ADDRESS}/opening-times.html` },
          { address: "https://www.hightownplumbingandheating.co.uk/files/price-list-2026.pdf" },
        ],
      },
    }),
  },
};

/** Only files nobody chose the names of: no list. */
export const LiveWithOtherFilesRefused: Story = {
  args: {
    state: liveState({ ...LIVE, refused: { pages: 0, documents: 0, others: 12, listed: [] } }),
  },
};

/** Many refused, with every other note there is, in the smallest window: the dialog doesn't scroll. */
export const LiveWithManyRefusedAndNotes: Story = {
  tags: ["short-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
    // However little room there is, the first page's name and address show whole.
    const [first] = within(dialog).getAllByRole("listitem");
    const list = first?.closest("[tabindex]");
    await expect(first?.getBoundingClientRect().bottom ?? Infinity).toBeLessThanOrEqual(
      list?.getBoundingClientRect().bottom ?? 0,
    );
  },
  // A web host's publish: what's said of who can see it is Netlify's alone.
  args: {
    state: liveState(
      {
        ...LIVE,
        check: "different",
        tooLate: true,
        versionSaved: false,
        refused: MANY_REFUSED,
        rulesPutBack: true,
        leftOut: MANY_LEFT_OUT,
      },
      15,
    ),
  },
};

/** The host's .htaccess put back from the copy a stopped publish had left there (#3249). */
export const LiveWithRulesPutBack: Story = {
  args: { state: liveState({ ...LIVE, rulesPutBack: true }) },
};

/** A version republished to Netlify, which put its earlier publish back: nothing sent (#70). */
export const RestoredOnNetlify: Story = {
  args: {
    state: liveState({
      ...LIVE,
      url: "https://rosas-bakery.netlify.app",
      uploaded: 0,
      unchanged: 0,
      removed: 0,
      restored: true,
    }),
  },
};

/**
 * Live on Netlify, but its visitors get Netlify's log-in page: a new project kept private, say
 * (4.4b, ADR 0006 decision 6).
 */
export const LiveButProtected: Story = {
  args: {
    state: (() => {
      const outcomes = createPublishOutcomes();
      outcomes.showLive({ ...LIVE, url: "https://rosas-bakery.netlify.app" });
      outcomes.markVisitors(LIVE.operationId, "protected");
      return outcomes.state;
    })(),
  },
};

/** Live on Netlify, but whether visitors can see it couldn't be checked (#3138). */
export const LiveVisitorsUnchecked: Story = {
  args: {
    state: (() => {
      const outcomes = createPublishOutcomes();
      outcomes.showLive({ ...LIVE, url: "https://rosas-bakery.netlify.app" });
      outcomes.markVisitors(LIVE.operationId, "unchecked");
      return outcomes.state;
    })(),
  },
};

/** That with every other note, in the smallest window: the list scrolls, not the dialog. */
export const LiveVisitorsUncheckedAndNotes: Story = {
  tags: ["short-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
  },
  args: { state: withEveryNote(MANY_LEFT_OUT, "unchecked") },
};

/** Live, though Cancel was pressed: it came too late (#3144). */
export const LiveCancelledTooLate: Story = {
  args: { state: liveState({ ...LIVE, check: "unchecked", tooLate: true }) },
};

/** That with every other note, in the smallest window: the list scrolls, not the dialog. */
export const LiveCancelledTooLateAndNotes: Story = {
  tags: ["short-window"],
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
  },
  // The live check doesn't run once it's cancelled, so nothing is said of it.
  args: {
    state: withEveryNote(MANY_LEFT_OUT, "unchecked", { check: "unchecked", tooLate: true }),
  },
};

/** Live on a host without a web address: nothing to open or copy yet. */
export const LiveWithoutAddress: Story = {
  args: { state: liveState({ ...LIVE, url: "", check: "unchecked" }) },
};

/** Another site published to the same folder: replace it only when asked (A8). */
export const ReplaceOtherSite: Story = {
  args: {
    state: (() => {
      const outcomes = createPublishOutcomes();
      void outcomes.askReplace("Rosa's Bakery");
      return outcomes.state;
    })(),
  },
};
