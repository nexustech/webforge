import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { useState } from "react";
import { expect, screen, waitFor } from "storybook/test";
import type { RecentSite } from "../../shared/ipc-contract.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { TitleBar } from "../shell/TitleBar.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { openRecent } from "../testing/open-recent.js";
import { createRecentList } from "./recent-list.js";
import { registerOpenRecent } from "./register-open-recent.js";

// File › Open Recent › Clear Recent…'s question (3.18): what it clears, and what stays; and the menu
// itself with sites of one name (#3147).

/** A recent site named `name`, opened on 27 Nov 2026 at `hour` o'clock. */
const recent = (id: string, name: string, hour: number, pinned: boolean): RecentSite => ({
  id: id.repeat(32),
  name,
  fileName: `${name}.wforge`,
  folder: String.raw`D:\Sites`,
  lastOpened: `2026-11-27T${String(hour).padStart(2, "0")}:00:00.000Z`,
  lastEdited: null,
  thumbnail: null,
  missing: false,
  pinned,
  open: false,
});

const SITES: RecentSite[] = [
  recent("a", "Bloom Bakery", 9, true),
  recent("b", "Rosa's Florist", 8, false),
];

/** A site, the same site's version opened as a new one beside it, and a copy kept elsewhere. */
const NAMESAKES: RecentSite[] = [
  { ...recent("a", "Bloom Bakery", 9, false), folder: "Websites", open: true },
  {
    ...recent("b", "Bloom Bakery", 8, false),
    folder: "Websites",
    fileName: "Bloom Bakery (Before Easter).wforge",
  },
  { ...recent("c", "Bloom Bakery", 7, false), folder: "Old websites" },
  recent("d", "Rosa's Florist", 6, false),
];

/** Two sites with the longest names, told apart by file and by folder. */
const LONG: RecentSite[] = [
  { ...recent("a", LONG_NAMES.site, 9, false), fileName: LONG_NAMES.fileName },
  { ...recent("b", LONG_NAMES.site, 8, false), folder: "Customer websites 2026 and after" },
  recent("c", "Rosa's Florist", 7, false),
];

/**
 * File › Open Recent, listing `sites`, nothing opened or cleared; with `menus`, in the title bar its
 * menu opens from.
 */
function Recent({
  sites = SITES,
  menus = false,
  longestItem = false,
}: {
  readonly sites?: readonly RecentSite[];
  readonly menus?: boolean;
  /** File with its longest item too: how wide it is sets where Open Recent opens. */
  readonly longestItem?: boolean;
}) {
  const [registry] = useState(createCommandRegistry);
  // As the window registers it (#2008), its Clear Recent question one of the window's dialogs.
  const [windowDialogs] = useState(() => {
    const made = createWindowDialogs();
    if (menus) {
      registry.register({
        id: COMMAND_IDS.openRecent,
        label: t("command.openRecent"),
        menu: "file",
        run: () => undefined,
      });
    }
    if (longestItem) {
      registry.register({
        id: COMMAND_IDS.saveKeptCopy,
        label: t("command.saveKeptCopy"),
        menu: "file",
        run: () => undefined,
      });
    }
    registerOpenRecent({
      commands: registry,
      windowDialogs: made,
      project: {
        openRecent: async () => ({ status: "canceled" }),
        clearRecent: async () => null,
      },
      recentSites: createRecentList(
        { listRecent: async () => [...sites] },
        "The list couldn't be read.",
      ),
      openSite: undefined,
      startOver: () => undefined,
    });
    return made;
  });
  return (
    <CommandRegistryProvider registry={registry}>
      {menus ? <TitleBar siteName="Bloom Bakery" /> : null}
      <WindowDialogs registry={windowDialogs} />
      <button
        type="button"
        hidden
        data-testid="clear-recent"
        onClick={() => registry.run(COMMAND_IDS.clearRecent)}
      />
    </CommandRegistryProvider>
  );
}

const meta = {
  title: "Dialogs/Clear Recent",
  component: Recent,
  tags: ["full-window"],
} satisfies Meta<typeof Recent>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Clear Recent…'s question. The list can't be brought back, so its button is red (#1445); pinned
 * sites stay.
 */
export const Asking: Story = {
  play: async () => {
    const run = await screen.findByTestId("clear-recent");
    // The command is registered once the sites are listed.
    await waitFor(async () => {
      run.click();
      await screen.findByRole("alertdialog", undefined, { timeout: 200 });
    });
  },
};

/**
 * Sites of one name: each has its folder, or its file's name where another is in the same folder,
 * as a version opened as a new site often is.
 */
export const SameNames: Story = {
  args: { sites: NAMESAKES, menus: true },
  play: async (context) => {
    await openRecent(context);
    await screen.findByRole("menuitem", { name: /Old websites/ });
  },
};

/**
 * Long names in a small window (#3080): beside File at its widest, the menu ends at the window's
 * edge, and a name that doesn't fit on one line goes onto a second.
 */
export const LongNames: Story = {
  tags: ["large-text-window"],
  args: { sites: LONG, menus: true, longestItem: true },
  play: async (context) => {
    await openRecent(context);
    const long = await screen.findByRole("menuitem", { name: /Customer websites/ });
    const short = screen.getByRole("menuitem", { name: "Rosa's Florist" });
    await expect(long.offsetHeight).toBeGreaterThan(short.offsetHeight);
  },
};
