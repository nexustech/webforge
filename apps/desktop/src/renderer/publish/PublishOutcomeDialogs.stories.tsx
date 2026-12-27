import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { expect, screen, within } from "storybook/test";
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
  args: {
    state: (() => {
      const outcomes = createPublishOutcomes();
      const live = { ...LIVE, check: "different", versionSaved: false } as const;
      outcomes.showLive({ ...live, leftOut: MANY_LEFT_OUT }, 15);
      outcomes.markProtected(LIVE.operationId);
      return outcomes.state;
    })(),
  },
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
      outcomes.markProtected(LIVE.operationId);
      return outcomes.state;
    })(),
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
