import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { screen, userEvent } from "storybook/test";
import type { ListVersionsResult } from "../../shared/ipc/versions.js";
import { askFirstForTest } from "../testing/fixtures.js";
import { type PanelStoryFixture, panelStory } from "../testing/stories.js";
import { registerVersionHistoryPanel } from "./register-version-history-panel.js";
import { createVersionList } from "./version-list.js";

// Version History as the versions area adds it, beside Undo History.
const meta = { title: "Panels/Registered/VersionHistory" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const nothing = async () => false;
const actions = {
  preview: nothing,
  restore: nothing,
  republish: () => undefined,
  rename: async () => undefined,
  keep: nothing,
  remove: nothing,
  openAsNewSite: async () => undefined,
  cleanUp: nothing,
};

/** The panel on a site whose versions main lists as `listed`. */
const storyOf = (listed: ListVersionsResult, fixture: PanelStoryFixture = {}) =>
  panelStory(
    (panels) =>
      registerVersionHistoryPanel(panels, {
        list: createVersionList(async () => listed),
        actions,
        onSave: () => undefined,
        askFirst: askFirstForTest(),
      }),
    fixture,
  );

/**
 * The height Version History's panel has in a 960 × 600 window, the app's smallest, measured in the
 * built app (#2255): 307 CSS px, opened from the folded left column. At 125% text the smallest
 * window is 1200 × 750 where the screen's work area allows it (`zoomedMinimumSize` caps it below
 * that on a smaller screen); that window lays out as 960 × 600 does, so it's 307 CSS px there too,
 * drawn at 384.
 */
const PANEL_AT_960 = 307;
/** What the story's box adds around the panel: its title row (the app's tab row) and padding. */
const AROUND = 30 + 24;

/**
 * A site with the person's own versions and {appName}'s, newest first. The longest content (#1867):
 * an automatic version with a long name, so a long name and the long date line ("· Saved by
 * {appName}") share a row; each wraps, never cut.
 */
const LISTED: ListVersionsResult = {
  status: "ok",
  bytes: 2_516_582,
  versions: [
    {
      id: "2d3e4f50-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
      name: "",
      reason: "on-publish",
      createdAt: "2026-11-06T16:20:00.000Z",
      bytes: 0,
      published: { at: "2026-11-06T16:20:00.000Z", to: "Rosa's host" },
    },
    {
      id: "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
      name: "Before: Move the Spring opening hours page into the Events folder",
      reason: "before-site-wide",
      createdAt: "2026-11-06T16:02:00.000Z",
      bytes: 1024,
    },
    {
      id: "4f0c1a52-8d3e-4b6a-9f21-7c5d8e9a0b11",
      name: "",
      reason: "before-site-wide",
      createdAt: "2026-11-06T15:42:00.000Z",
      bytes: 1024,
    },
    {
      id: "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
      name: "Before the new menu",
      reason: "manual",
      createdAt: "2026-11-06T10:05:00.000Z",
      bytes: 524_288,
    },
    {
      id: "9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b",
      name: "",
      reason: "daily",
      createdAt: "2026-11-06T08:30:00.000Z",
      bytes: 2048,
    },
    {
      id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e",
      name: "Spring opening hours, with the long name a person might give a version",
      reason: "manual",
      createdAt: "2026-10-28T17:15:00.000Z",
      bytes: 1_990_000,
    },
  ],
};

export const VersionHistory: Story = storyOf(LISTED);

/** The newest was sent to Netlify, which hasn't said whether it went live (#3178). */
export const SentNotLive: Story = storyOf({
  ...LISTED,
  versions: [
    {
      id: "3e4f5061-7b8c-4d9e-8f0a-2b3c4d5e6f70",
      name: "",
      reason: "on-publish",
      createdAt: "2026-11-06T18:45:00.000Z",
      bytes: 4096,
    },
    ...LISTED.versions,
  ],
});

/** The same at 125% interface text, which is the window's zoom: the same here. */
export const At125: Story = {
  render: () => <div style={{ zoom: 1.25 }}>{storyOf(LISTED).render()}</div>,
};

/**
 * Clean Up suggested (#2247): the site's file holds space it would give back, left from before
 * this opening. At the height Version History has in a 960 × 600 window, so the list still shows a
 * row under the suggestion.
 */
export const CleanUpSuggested: Story = storyOf(
  { ...LISTED, cleanUpFrees: 12_582_912 },
  { height: PANEL_AT_960 + AROUND },
);

/** The same at 125% interface text: the same CSS height, drawn a quarter larger. */
export const CleanUpSuggestedAt125: Story = {
  render: () => (
    <div style={{ zoom: 1.25 }}>
      {storyOf({ ...LISTED, cleanUpFrees: 12_582_912 }, { height: PANEL_AT_960 + AROUND }).render()}
    </div>
  ),
};

/** A new site, with no versions yet. */
export const NoVersions: Story = storyOf({ status: "ok", bytes: 0, versions: [] });

/**
 * Versions the person renamed (#1484) and versions {appName} saved that they keep (#1494): the
 * longest row, a kept one with a name of the most a version's name takes, wraps whole.
 */
export const RenamedAndKept: Story = storyOf({
  status: "ok",
  bytes: 1_048_576,
  versions: [
    {
      id: "6e7f8091-a2b3-4c4d-8e5f-6a7b8c9d0e1f",
      name: "",
      reason: "daily",
      createdAt: "2026-11-06T08:30:00.000Z",
      bytes: 2048,
      renamed: "Spring opening",
      keptBy: "person",
    },
    {
      id: "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
      name: "Before deleting 3 pages",
      reason: "before-site-wide",
      createdAt: "2026-11-05T16:02:00.000Z",
      bytes: 1024,
      renamed:
        "The menu and opening hours as they were before the summer, kept for the next time we close in August",
      keptBy: "person",
    },
    {
      id: "4f0c1a52-8d3e-4b6a-9f21-7c5d8e9a0b11",
      name: "",
      reason: "daily",
      createdAt: "2026-11-04T08:30:00.000Z",
      bytes: 1024,
    },
    {
      id: "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
      name: "",
      reason: "manual",
      createdAt: "2026-11-01T10:05:00.000Z",
      bytes: 524_288,
      renamed: "The first menu",
    },
  ],
});

/** Opens version `name`'s menu, chooses `item` and waits for its question. */
const asking = (name: string, item: string) => async () => {
  await userEvent.click(
    await screen.findByRole("button", { name: t("versionHistory.actions", { name }) }),
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
  await screen.findByRole("alertdialog");
};

/**
 * A question's stories are drawn in a box that, with the story's own padding, fills the screenshot
 * (480 px) exactly, so the picture shows the whole overlay behind the question, not the top of a
 * taller one.
 */
const ASKED_HEIGHT = 452;

/** Restore… asks first, in the ordinary colour: Undo brings the site back (D7, #1445). */
export const RestoreAsked: Story = {
  ...storyOf(LISTED, { height: ASKED_HEIGHT }),
  play: asking("Before the new menu", t("versionHistory.restore")),
};

/** Delete… asks first, in red: a deleted version can't be brought back (T6, #1445). */
export const DeleteAsked: Story = {
  ...storyOf(LISTED, { height: ASKED_HEIGHT }),
  play: asking("Before the new menu", t("versionHistory.delete")),
};
