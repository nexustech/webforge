import type { Meta, StoryObj } from "@storybook/react-vite";
import { takingClicks } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { screen, userEvent } from "storybook/test";
import type { Diagnostics } from "../../shared/diagnostics.js";
import { DiagnosticsDialog } from "./Diagnostics.js";

// Help › Diagnostics… (5.41, BD-2): what the usage summary holds, in words, before a tester saves
// it to attach to a report. Nothing is sent.

const noop = () => undefined;

/** A tester's summary after a few days. */
const SUMMARY: Diagnostics = {
  installId: "5d0c1f6e-6a2b-4c3d-8e9f-0a1b2c3d4e5f",
  since: Date.UTC(2026, 10, 1),
  computer: {
    version: "0.3.0",
    channel: "beta",
    platform: "win32",
    arch: "x64",
    osVersion: "10.0.26300",
    memoryGb: 16,
    scale: 1.5,
    language: "en",
  },
  counts: [
    { field: "sites.started", name: "template", count: 3 },
    { field: "sites.templates", name: "cafe", count: 2 },
    { field: "sites.firstEdits", count: 4 },
    { field: "sites.previews", count: 5 },
    { field: "sites.exports", count: 1 },
    { field: "tour.taken", count: 1 },
    { field: "used.added", name: "Hero", count: 2 },
    { field: "failures.crashReports", count: 1 },
  ],
  timings: [
    { field: "startup", samples: 3, medianMs: 1100 },
    { field: "openSite", samples: 2, medianMs: 2400 },
    // One export, timed once (#1754): its line says so rather than "in the middle of 1 times".
    { field: "export", samples: 1, medianMs: 6200 },
    { field: "preview", samples: 0, medianMs: 0 },
  ],
};

const meta = {
  title: "Dialogs/Diagnostics",
  component: DiagnosticsDialog,
  tags: ["full-window"],
  args: {
    open: true,
    onOpenChange: noop,
    status: null,
    onSave: noop,
    onOpenFolder: noop,
    onClear: noop,
    diagnostics: { status: "ready", value: SUMMARY },
  },
} satisfies Meta<typeof DiagnosticsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A tester's summary after a few days: what they did, what failed, and how long things took. */
export const Summary: Story = {};

/**
 * A count by each kind of name (#1447), each in the app's words, never as stored: a way of
 * starting, a template, a step, the tour's step, a command and a command not registered here, a
 * component, a failure, a Site Check rule, an AI app, a tool and what came of it, and a name
 * this version doesn't list.
 */
export const EveryKindOfName: Story = {
  args: {
    diagnostics: {
      status: "ready",
      value: {
        ...SUMMARY,
        counts: [
          { field: "sites.started", name: "quickStart", count: 2 },
          { field: "sites.templates", name: "photographer", count: 1 },
          { field: "sites.published", name: "sftp", count: 1 },
          { field: "quickStart.cancelled", name: "details", count: 1 },
          { field: "tour.closedAt", name: "2", count: 1 },
          { field: "used.commands", name: "page.goto", count: 6 },
          { field: "used.commands", name: "view.zoomIn", count: 2 },
          { field: "used.added", name: "Hero", count: 2 },
          { field: "used.added", name: "shared", count: 1 },
          { field: "failures.publish", name: "network", count: 1 },
          { field: "siteCheck.should", name: "altText", count: 3 },
          { field: "aiApps.apps", name: "claude", count: 1 },
          { field: "aiApps.tools", name: "editText", count: 4 },
          { field: "aiApps.outcomes", name: "declined", count: 1 },
          { field: "sites.templates", name: "bakery-2027", count: 1 },
        ],
      },
    },
  },
};

/**
 * The summary scrolled to how long things took, the window's last section: a timing taken once
 * reads "timed once", one never taken "not timed yet" (#1754).
 */
export const Timings: Story = {
  play: async () => {
    const heading = await screen.findByRole("heading", { name: t("diagnostics.section.timings") });
    heading.scrollIntoView({ block: "start" });
  },
};

/** Just saved, to attach to a report. */
export const Saved: Story = { args: { status: "saved" } };

/** They couldn't be cleared (#3138). */
export const ClearFailed: Story = { args: { status: "clear-failed" } };

/** Clear…'s question: the diagnostics can't be brought back, so its button is red (#1445). */
export const Clearing: Story = {
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Clear…" })));
    await screen.findByRole("alertdialog");
  },
};
