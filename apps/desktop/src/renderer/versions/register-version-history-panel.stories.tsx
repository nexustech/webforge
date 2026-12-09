import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ListVersionsResult } from "../../shared/ipc/versions.js";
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
  rename: nothing,
  keep: nothing,
  remove: nothing,
  openAsNewSite: async () => undefined,
  cleanUp: nothing,
};

/** The panel on a site whose versions main lists as `listed`. */
const storyOf = (listed: ListVersionsResult, fixture: PanelStoryFixture = {}) =>
  panelStory(
    (panels) =>
      registerVersionHistoryPanel(
        panels,
        createVersionList(async () => listed),
        actions,
        () => undefined,
      ),
    fixture,
  );

/**
 * The height Version History has in a 960 × 600 window, the app's smallest, at 100% text: about
 * 285 px under Undo History in the left column's bottom (#2247's review). The panels' box adds its
 * padding (12 px a side) around it.
 */
const SLOT_AT_960 = 285;
const PADDING = 24;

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
  { height: SLOT_AT_960 + PADDING },
);

/**
 * The same at 125% interface text: the window's zoom, so the slot holds 285 / 1.25 CSS pixels,
 * drawn at 285.
 */
export const CleanUpSuggestedAt125: Story = {
  render: () => (
    <div style={{ zoom: 1.25 }}>
      {storyOf(
        { ...LISTED, cleanUpFrees: 12_582_912 },
        { height: Math.round(SLOT_AT_960 / 1.25) + PADDING },
      ).render()}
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
