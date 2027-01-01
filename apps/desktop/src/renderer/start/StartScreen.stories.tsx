import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { storyTheme } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { useState } from "react";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import type { ProjectApi, RecentSite } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { openFailureMessage } from "../../shared/open-failure.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { storyPreloadApi } from "../testing/story-preload.js";
import { endSiteOpening, siteChosen } from "./open-site.js";
import { StartScreen, type StartScreenProps } from "./StartScreen.js";

/** A story's arguments: the start screen's, with its site calls in place of the whole API. */
type StoryArgs = Omit<StartScreenProps, "api"> & {
  readonly project: Partial<ProjectApi>;
};

// The window with no site open (F-SITE-1, F-SITE-2, LF-10): start one, open one, try an example,
// or pick a recent one (2.20, B6). The preload API's calls are stand-ins, so nothing opens.

/** A recent site, edited and opened at fixed times so screenshots stay the same. */
const recent = (id: string, name: string, extra: Partial<RecentSite> = {}): RecentSite => ({
  id: id.repeat(32).slice(0, 32),
  name,
  fileName: `${name}.wforge`,
  folder: "Documents",
  lastOpened: "2026-10-20T09:30:00.000Z",
  lastEdited: "2026-10-20T09:15:00.000Z",
  thumbnail: null,
  missing: false,
  pinned: false,
  open: false,
  ...extra,
});

/** The site calls a story's start screen makes, listing `sites`. */
const project = (sites: readonly RecentSite[]): StoryArgs["project"] => ({
  create: async () => ({ status: "canceled" }),
  open: async () => ({ status: "canceled" }),
  openZip: async () => ({ status: "canceled" }),
  listRecent: async () => [...sites],
  openRecent: async () => ({ status: "canceled" }),
  pinRecent: async () => null,
  removeRecent: async () => null,
  clearRecent: async () => null,
});

/** The development example, so Try an example shows. */
const example: TemplateSummary = {
  id: "cafe",
  category: "food",
  example: true,
  pages: 2,
  pageList: [],
  theme: "light",
  thumbnail: null,
};

const many = [
  recent("a", "Rosa's Bakery", { pinned: true }),
  recent("b", "Hightown Plumbing", { lastEdited: null }),
  recent("c", "Old portfolio", { missing: true }),
  recent("d", "Corner Café", { folder: "Sites" }),
  recent("e", "Bloom Florist"),
  recent("f", "Clarity Accounts", { folder: "Work" }),
];

/** The preload API a story's start screen is given, with `calls` for its sites (#2008). */
const storyApi = (calls: StoryArgs["project"], { crashed = false } = {}) =>
  storyPreloadApi({
    project: calls,
    app: { hasCrashNotice: async () => crashed },
    templates: { list: async () => [example] },
    updates: { status: async () => ({ state: "idle" }) },
    // AI apps, off, as on a first start (#1244).
    mcp: {
      status: async () => ({
        enabled: false,
        address: null,
        moved: false,
        lost: false,
        apps: [],
        unlisted: false,
      }),
    },
  });

/**
 * A story's start screen, its preload API made once, as `main.tsx` gives one for the window's life:
 * made again on each draw, the start screen's areas would register again and read again.
 */
function StoryStartScreen({
  calls,
  crashed = false,
  ...props
}: Omit<StartScreenProps, "api"> & {
  readonly calls: StoryArgs["project"];
  readonly crashed?: boolean;
}) {
  const [api] = useState(() => storyApi(calls, { crashed }));
  return <StartScreen {...props} api={api} />;
}

const meta = {
  title: "Start/StartScreen",
  // The whole window, as the app shows it: screenshotted at 1280×800 (e2e/visual).
  tags: ["full-window"],
  parameters: { layout: "fullscreen" },
  // A story that opens a site leaves the window waiting, which the next one mustn't inherit.
  beforeEach: () => endSiteOpening,
  decorators: [
    (Story) => (
      <div style={{ height: "100vh" }}>
        <Story />
      </div>
    ),
  ],
  // Each story gives its site calls; the rest of the preload API is the stories' own (#2008).
  render: ({ project: calls, ...args }) => <StoryStartScreen {...args} calls={calls} />,
  args: {
    info: { name: "Webforge", version: "1.0.0" },
    preferences: DEFAULT_PREFERENCES,
    restart: () => undefined,
    locale: "en-GB",
    project: project([]),
  },
} satisfies Meta<StoryArgs>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The first start: nothing opened yet. */
export const FirstStart: Story = {};

/** Many recent sites, one pinned to the top and one no longer where it was. */
export const RecentSites: Story = { args: { project: project(many) } };

/**
 * Recent sites with the longest names, in the smallest window (UI rules §8.5, #1767): a long folder
 * gives way first, and a long file's name is cut only in its middle, its .wforge always in view.
 */
export const RecentSitesLongNames: Story = {
  tags: ["short-window"],
  args: {
    project: project([
      recent("a", LONG_NAMES.site, { folder: LONG_NAMES.folder, fileName: LONG_NAMES.fileName }),
      recent("b", "Hightown Plumbing", { folder: "Sites", fileName: LONG_NAMES.fileName }),
      recent("c", "Corner Café", { folder: LONG_NAMES.folder }),
      recent("d", "Rosa's Bakery", { folder: "", fileName: LONG_NAMES.fileName }),
    ]),
  },
  play: async ({ canvasElement }) => {
    const cards = await waitFor(() => {
      const found = [...canvasElement.querySelectorAll<HTMLElement>("main li > button")];
      return found.length === 4 ? found : null;
    });
    for (const card of cards) {
      // The file's end, its .wforge and what's before it, is wholly inside the card's text.
      // The part shown, not FileName's box around it, whose copy for a screen reader ends the same.
      const end = [...card.querySelectorAll<HTMLElement>("[aria-hidden] > span.shrink-0")].find(
        (each) => each.textContent?.endsWith(".wforge"),
      );
      const text = end?.closest<HTMLElement>(".p-3");
      if (end === undefined || text === null || text === undefined) {
        throw new Error(`No file name's end on "${card.textContent}"`);
      }
      const inside = end.getBoundingClientRect().right <= text.getBoundingClientRect().right + 0.5;
      if (!inside || end.scrollWidth > end.clientWidth) {
        throw new Error(`"${end.textContent}" is cut on "${card.textContent}"`);
      }
    }
  },
};

/** Two pinned sites before the rest. */
export const Pinned: Story = {
  args: {
    project: project([
      recent("a", "Rosa's Bakery", { pinned: true }),
      recent("d", "Corner Café", { pinned: true, folder: "Sites" }),
      recent("b", "Hightown Plumbing"),
    ]),
  },
};

/** Searching the recent sites: only those whose name, file or folder match. */
export const Searching: Story = {
  args: { project: project(many) },
  play: async ({ canvasElement }) => {
    const search = await waitFor(() =>
      canvasElement.querySelector<HTMLInputElement>('input[type="search"]'),
    );
    // React reads a typed value from the input event, through the element's own value setter.
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setValue?.call(search, "café");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  },
};

/**
 * A recent site opening that takes over a second (#1745): its card says so, and the rest of the
 * screen waits until the window starts over with it.
 */
export const Opening: Story = {
  args: {
    project: { ...project(many), openRecent: () => new Promise(() => undefined) },
  },
  play: async ({ canvasElement }) => {
    const card = await waitFor(() =>
      [...canvasElement.querySelectorAll<HTMLButtonElement>("main li > button")].find((each) =>
        each.textContent?.includes("Rosa's Bakery"),
      ),
    );
    card.click();
    // The card says it's opening once the one delay has passed.
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS));
    await waitFor(() => canvasElement.querySelector('li[aria-busy="true"] [role="status"] svg'));
  },
};

/**
 * A site opening that was asked for with Open…, the title bar or the File menu, not a card (#1745):
 * the screen waits, dimmed, and says a site is opening over it.
 */
export const OpeningElsewhere: Story = {
  args: {
    project: { ...project(many), open: () => new Promise(() => undefined) },
  },
  play: async ({ canvasElement }) => {
    const open = await waitFor(() =>
      [...canvasElement.querySelectorAll<HTMLButtonElement>("aside button")].find(
        (each) => each.textContent === t("site.start.open"),
      ),
    );
    open.click();
    // As main says once the person has chosen a file in its dialog, which a story has none of.
    siteChosen();
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS));
    await waitFor(() => canvasElement.querySelector('[role="status"]:not(.sr-only) svg'));
  },
};

/** Chooses a file with Open, which fails: why it can't be opened shows above the list. */
async function chooseAFileThatFails(canvasElement: HTMLElement) {
  const open = await waitFor(() =>
    [...canvasElement.querySelectorAll<HTMLButtonElement>("aside button")].find(
      (each) => each.textContent === t("site.start.open"),
    ),
  );
  open.click();
  await waitFor(() => canvasElement.querySelector('main [role="alert"]'));
}

/** A file that isn't a site, chosen with Open: why, and what to choose, above the list (#1167). */
export const NotASite: Story = {
  args: {
    project: {
      ...project(many),
      open: async () => ({ status: "failed", reason: "not-a-project" }),
    },
  },
  play: ({ canvasElement }) => chooseAFileThatFails(canvasElement),
};

/**
 * A site from an early version, before the site format's floor (5.53): what it was, and the
 * release that still opens it, above the list, beside Choose Another File…. In the app's smallest
 * window, 960 × 600, where the message wraps.
 */
export const FromAnEarlyVersion: Story = {
  tags: ["short-window"],
  args: {
    project: {
      ...project(many),
      open: async () => ({ status: "failed", reason: "older-format" }),
    },
  },
  play: ({ canvasElement }) => chooseAFileThatFails(canvasElement),
};

/**
 * A site this version can't read, nor any backup of it (#3164): the longest of these messages, in
 * the app's smallest window.
 */
export const CannotRead: Story = {
  tags: ["short-window"],
  args: {
    project: {
      ...project(many),
      open: async () => ({ status: "failed", reason: "unreadable" }),
    },
  },
  play: ({ canvasElement }) => chooseAFileThatFails(canvasElement),
};

/** The Help tab: the shortcuts sheet and Try an example. */
export const Help: Story = {
  play: async ({ canvasElement }) => {
    const tab = await waitFor(() =>
      [...canvasElement.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        (each) => each.textContent === t("site.start.help"),
      ),
    );
    // Radix's tabs change on a primary mouse button's press.
    tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    await waitFor(() =>
      canvasElement.querySelector('[role="tabpanel"][data-state="active"] li') === null
        ? undefined
        : true,
    );
  },
};

/**
 * The recent sites can't be read (#1971, #2008): the welcome, its cards still the ways in, and a
 * message saying so and what to do instead, in the app's smallest window.
 */
export const RecentListUnreadable: Story = {
  tags: ["short-window"],
  args: {
    project: { ...project([]), listRecent: () => Promise.reject(new Error("Unreadable")) },
  },
  render: ({ project: calls, ...args }, { globals }) => (
    <StoryStartScreen
      {...args}
      calls={calls}
      preferences={{
        ...DEFAULT_PREFERENCES,
        theme: storyTheme(globals),
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      [...canvasElement.ownerDocument.querySelectorAll("[data-sonner-toast]")].find((each) =>
        each.textContent?.includes(t("site.start.listUnreadableHere")),
      ),
    );
  },
};

/**
 * A toast in the appearance the screen shows (#1970): the notice after a crash, which the start
 * screen shows itself and keeps until it's closed, with its close button drawn light on a light
 * screen. The person's appearance is the story's.
 */
export const Toast: Story = {
  // In the app's smallest window, where the PR's before and after are shown.
  tags: ["short-window"],
  args: {
    project: project([recent("a", "Rosa's Bakery"), recent("b", "Hightown Plumbing")]),
  },
  // Main says Webforge closed unexpectedly last time (#1733).
  render: ({ project: calls, ...args }, { globals }) => (
    <StoryStartScreen
      {...args}
      calls={calls}
      crashed
      preferences={{
        ...DEFAULT_PREFERENCES,
        theme: storyTheme(globals),
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => canvasElement.querySelector("main li"));
    await waitFor(() =>
      canvasElement.ownerDocument.querySelector("[data-sonner-toast] [data-close-button]"),
    );
  },
};

/** `find`'s element, once the story has drawn it (the list arrives from a promise). */
async function waitFor<T>(find: () => T | null | undefined): Promise<T> {
  for (let tries = 0; tries < 50; tries++) {
    const found = find();
    if (found !== null && found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("The story never drew what it waits for");
}

/** The window's site couldn't be read as it started (#3162): why, and another file to choose. */
export const SiteUnreadable: Story = {
  args: { project: project(many), failed: openFailureMessage({ reason: "corrupt" }) },
};
