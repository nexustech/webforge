import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, type EditorLevel, EditorLevelProvider, MenuClearance } from "@webforge/editor-ui";
import { reason } from "@webforge/i18n";
import { BotIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { TITLE_BAR_HEIGHT } from "../../shared/title-bar.js";
import type { AutosaveState } from "../storage/autosave.js";
import { SaveStatus } from "../storage/SaveStatus.js";
import { CANVAS_TOOLBAR } from "../testing/canvas-toolbar-props.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { openRecent } from "../testing/open-recent.js";
import { AdvancedModeMark } from "./AdvancedModeMark.js";
import { CanvasToolbar } from "./CanvasToolbar.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, type CommandSpec, createCommandRegistry } from "./commands.js";
import { ModeToggle } from "./ModeToggle.js";
import { TitleBar } from "./TitleBar.js";
import { ToolRow } from "./ToolRow.js";

const noop = () => undefined;

/** What the window's own buttons take of the bar on Windows at 100%, in place of its 4 px. */
const WINDOW_CONTROLS_PX = 133;

/** The commands the title bar shows once every area has contributed its own. */
const COMMANDS: readonly CommandSpec[] = [
  {
    id: COMMAND_IDS.newSite,
    label: "New Site…",
    menu: "file",
    run: noop,
  },
  {
    id: COMMAND_IDS.openSite,
    label: "Open Site…",
    menu: "file",
    run: noop,
  },
  { id: COMMAND_IDS.undo, label: "Undo", menu: "edit", run: noop },
  // Off, saying why, as the history area sets it (UR-11).
  {
    id: COMMAND_IDS.redo,
    label: "Redo",
    menu: "edit",
    ...availability(reason("editor.redo.none")),
    run: noop,
  },
  // What Site Check found (#1009).
  {
    id: COMMAND_IDS.siteCheck,
    label: "Site Check",
    status: "5 to fix · 13 tips",
    shortStatus: "5 to fix",
    leastStatus: "5",
    run: noop,
  },
  { id: COMMAND_IDS.preview, label: "Preview", menu: "file", run: noop },
  { id: COMMAND_IDS.exportSite, label: "Export Site…", menu: "file", run: noop },
  { id: COMMAND_IDS.publish, label: "Publish…", menu: "file", run: noop },
];

function WithCommands({
  commands,
  width,
  siteName = "Bloom Bakery",
  searchHelp,
  level = "simple",
  start = false,
  saveStatus = savedAs({ status: "saved" }),
  aiStatus,
  textZoom = 1,
}: {
  readonly commands: readonly CommandSpec[];
  /** The window's width, in pixels: the story's own otherwise. */
  readonly width?: number;
  /** The site's name in the command box. */
  readonly siteName?: string;
  /** Opens Help searching a query, offered when no command matches (#1938). */
  readonly searchHelp?: (query: string) => void;
  /** The editor's level, Simple unless given (#1749). */
  readonly level?: EditorLevel;
  /** The start screen's: no second row. */
  readonly start?: boolean;
  /** The save status: "Saved" unless given. */
  readonly saveStatus?: ReactNode;
  /** The AI apps' status: nothing unless given. */
  readonly aiStatus?: ReactNode;
  /**
   * The interface's text size, as Settings sets it (1.25 for 125%): the window's `width` drawn at
   * that zoom, `width / textZoom` CSS px wide, as the app draws it.
   */
  readonly textZoom?: number;
}) {
  const [registry] = useState(() => {
    const created = createCommandRegistry();
    for (const command of commands) created.register(command);
    return created;
  });
  return (
    <CommandRegistryProvider registry={registry}>
      <EditorLevelProvider level={level}>
        <div style={width === undefined ? undefined : { width: width / textZoom, zoom: textZoom }}>
          <TitleBar
            siteName={siteName}
            searchHelp={searchHelp}
            tools={
              start ? undefined : (
                <ToolRow
                  saveStatus={saveStatus}
                  modes={MODES}
                  aiStatus={aiStatus}
                  canvasTools={<CanvasToolbar {...CANVAS_TOOLBAR} />}
                />
              )
            }
          />
        </div>
      </EditorLevelProvider>
    </CommandRegistryProvider>
  );
}

const meta = {
  title: "Shell/TitleBar",
  component: TitleBar,
  parameters: { layout: "fullscreen" },
  args: { siteName: "Bloom Bakery" },
} satisfies Meta<typeof TitleBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every area has contributed its commands (Redo has nothing to redo). */
export const Complete: Story = {
  render: () => <WithCommands commands={COMMANDS} />,
};

const START = new Set<string>([COMMAND_IDS.newSite, COMMAND_IDS.openSite]);

/** The start screen: no site open, so one row, its menus and Search Commands only (#1009, UR-16). */
export const StartScreen: Story = {
  render: () => (
    <WithCommands start commands={COMMANDS.filter((command) => START.has(command.id))} />
  ),
};

/**
 * A 960 px window: the menus' titles and the buttons' words as at any width, nothing cut off or
 * over anything else (UR-16).
 */
export const At960: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={COMMANDS} width={960} />,
};

/**
 * A 1280 px window, the size the app opens at: Site Check shows what most needs doing, and Preview,
 * Export and Publish their names, Publish filled (#1009).
 */
export const At1280: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={COMMANDS} width={1280} />,
};

/** A 1440 px window: their names, with room to spare (#1009). */
export const At1440: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={COMMANDS} width={1440} />,
};

/** Site Check found nothing to fix and no tips (#1009), in a 960 px window. */
export const NoProblems: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS.map((command) =>
        command.id === COMMAND_IDS.siteCheck
          ? { ...command, status: "No problems", shortStatus: "No problems" }
          : command,
      )}
      width={960}
    />
  ),
};

/** The phone preview's commands, as the preview registers them while a phone can open it. */
const PHONE_ON: readonly CommandSpec[] = [
  ...COMMANDS,
  { id: COMMAND_IDS.stopPhonePreview, label: "Stop Phone Preview", menu: "file", run: noop },
  { id: COMMAND_IDS.showPhonePreview, label: "Show Phone Preview…", run: noop },
];

/**
 * A phone can open the preview (3.2), in a 960 px window: the phone's icon, tagged as on, after
 * Design | Content (#1438).
 */
export const PhonePreviewOnAt960: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={PHONE_ON} width={960} />,
};

/** The View menu's command while Advanced mode is on: it offers Simple mode. */
const USE_SIMPLE: CommandSpec = {
  id: COMMAND_IDS.editorLevel,
  label: "Use Simple Mode",
  menu: "view",
  run: noop,
};

/** Every area's commands, in Advanced mode. */
const ADVANCED_ON: readonly CommandSpec[] = [...COMMANDS, USE_SIMPLE];

/** Design | Content with Advanced mode's mark beside it, as App gives them (#1749). */
const MODES = (
  <>
    <ModeToggle mode="design" onModeChange={noop} />
    <AdvancedModeMark />
  </>
);

/** Advanced mode on in a 960 px window: its mark, always shown (UR-9, #1749). */
export const AdvancedOnAt960: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={ADVANCED_ON} level="advanced" width={960} />,
};

/** The mark pressed: its menu offers Use Simple Mode (#1749). */
export const AdvancedMenu: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={ADVANCED_ON} level="advanced" width={1366} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Advanced" }));
    // In a portal on the body. Found, not checked as visible: it fades in (as Open Recent's).
    await within(canvasElement.ownerDocument.body).findByRole("menuitem", {
      name: "Use Simple Mode",
    });
  },
};

/** One in each of the menus the rest leave empty, so all five have a title, as in the app. */
const OTHER_MENUS: readonly CommandSpec[] = [
  { id: COMMAND_IDS.theme, label: "Show Theme Tab", menu: "site", run: noop },
  { id: COMMAND_IDS.help, label: "Help Topics", menu: "help", run: noop },
];

/** What the window's own buttons and the bar's edge take on Linux at 100%, in place of its 4 px. */
const LINUX_CONTROLS_PX = 109;

/** Every area's commands, with Site Check's `status` in full, its words and its number. */
const withCount = (status: string, leastStatus?: string) =>
  [...COMMANDS, ...OTHER_MENUS].map((command) =>
    command.id === COMMAND_IDS.siteCheck
      ? { ...command, status, shortStatus: status, leastStatus }
      : command,
  );

/**
 * 150% text on the two small laptops, 1093 px (1366 px at 125% scaling) and 1024 px wide, each with
 * things to fix and with no problems (#3080): Site Check's words go at the first, its number or its
 * icon left, and the command box's shortcut too at the second. No button goes. Each bar is drawn as
 * wide as the room Linux's window buttons leave, as the pictures are drawn in its type.
 */
export const SmallLaptopAt150: Story = {
  tags: ["wide-window"],
  render: () => (
    <div className="flex flex-col gap-2">
      {[1093, 1024].flatMap((width) =>
        [withCount("99 to fix", "99"), withCount("No problems")].map((commands, index) => (
          <WithCommands
            key={`${width} ${index === 0 ? "to fix" : "clear"}`}
            commands={commands}
            width={width - LINUX_CONTROLS_PX}
            textZoom={1.5}
          />
        )),
      )}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const story = within(canvasElement);
    const words = () =>
      story.getAllByRole("button", { name: /^Site Check/ }).map((button) => button.textContent);
    await waitFor(() => expect(words()).toEqual(["99", "", "99", ""]));
    // The shortcut in the two wider bars only.
    await expect(canvasElement.querySelectorAll("kbd")).toHaveLength(2);
  },
};

/** Every optional control's commands, with Site Check's longest count. */
const EVERYTHING: readonly CommandSpec[] = [
  ...PHONE_ON.map((command) =>
    command.id === COMMAND_IDS.siteCheck
      ? { ...command, status: "99 to fix · 99 tips", shortStatus: "99 to fix", leastStatus: "99" }
      : command,
  ),
  USE_SIMPLE,
  ...OTHER_MENUS,
];

/** An AI app's sign, as AiAppsStatus draws it while one is connected. */
const AI_APP = (
  <Button variant="ghost" size="icon" aria-label="Connected: Claude">
    <BotIcon className="text-info" aria-hidden />
  </Button>
);

/** Every optional control on, with the longest site name. */
const EVERY_MARK = {
  commands: EVERYTHING,
  level: "advanced",
  aiStatus: AI_APP,
  siteName: LONG_NAMES.site,
} as const;

/**
 * Every mark and optional control on, with the longest words, at 960, 1280 and 1440 px and on a
 * 1024 px screen with the interface's text at 125%, the least room there is (#2475, UR-16): the same
 * controls at each, none over another. The story has none of the window's own buttons: each bar is
 * drawn as wide as the room between them.
 */
export const EveryMark: Story = {
  tags: ["wide-window"],
  render: () => (
    <div className="flex flex-col gap-2">
      {[960, 1280, 1440].map((width) => (
        <WithCommands
          key={width}
          {...EVERY_MARK}
          width={width - WINDOW_CONTROLS_PX}
          saveStatus={savedAs({ status: "error", failure: "unknown" })}
        />
      ))}
      <WithCommands
        {...EVERY_MARK}
        width={1024 - WINDOW_CONTROLS_PX}
        textZoom={1.25}
        saveStatus={savedAs({ status: "error", failure: "unknown" })}
      />
    </div>
  ),
};

/** The title bar with Export as a split button: a command that goes with it. */
function WithSplitButton() {
  return (
    <WithCommands
      commands={[
        ...COMMANDS,
        {
          id: COMMAND_IDS.saveSiteZip,
          label: "Export as ZIP…",
          more: COMMAND_IDS.exportSite,
          run: noop,
        },
      ]}
    />
  );
}

/**
 * A command that goes with Export (LF-13), as ZIP export will (3.3): Export becomes a split
 * button, its caret open.
 */
export const SplitButton: Story = {
  render: () => <WithSplitButton />,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "More Export options" }),
    );
  },
};

/** The split button's caret pointed at (UI rules §8.4, #1743): its tooltip names it. */
export const SplitButtonTooltip: Story = {
  render: () => <WithSplitButton />,
  play: async ({ canvasElement }) => {
    await userEvent.hover(
      within(canvasElement).getByRole("button", { name: "More Export options" }),
    );
    await within(canvasElement.ownerDocument.body).findByRole("tooltip");
  },
};

/** File › Open Recent open (3.18): the latest sites, the folder where two share a name. */
export const OpenRecent: Story = {
  render: () => (
    <WithCommands
      commands={[
        ...COMMANDS.slice(0, 2),
        { id: COMMAND_IDS.openRecent, label: "Open Recent", menu: "file", run: noop },
        ...["Bloom Bakery (Sites)", "Bloom Bakery (Old sites)", "Rosa's Florist", "Sam Lee"].map(
          (label, index): CommandSpec => ({
            id: `${COMMAND_IDS.openRecent}.${String(index).repeat(32)}`,
            label,
            submenu: COMMAND_IDS.openRecent,
            run: noop,
          }),
        ),
        {
          id: COMMAND_IDS.clearRecent,
          label: "Clear Recent…",
          submenu: COMMAND_IDS.openRecent,
          separated: true,
          run: noop,
        },
        ...COMMANDS.slice(2),
      ]}
    />
  ),
  play: openRecent,
};

/** No recent sites yet: the submenu says so, its one item off. */
export const OpenRecentEmpty: Story = {
  render: () => (
    <WithCommands
      commands={[
        ...COMMANDS.slice(0, 2),
        { id: COMMAND_IDS.openRecent, label: "Open Recent", menu: "file", run: noop },
        {
          id: COMMAND_IDS.noRecent,
          label: "No Recent Sites",
          submenu: COMMAND_IDS.openRecent,
          enabled: false,
          disabledReason: reason("command.noRecent.reason"),
          run: noop,
        },
      ]}
    />
  ),
  play: openRecent,
};

/** The palette open (Ctrl/Cmd+P): commands, pages to go to and things to add (UX-11). */
export const Palette: Story = {
  render: () => (
    <WithCommands
      commands={[
        ...COMMANDS,
        { id: "page.goto.home", label: "Home", palette: "pages", keywords: ["index"], run: noop },
        { id: "page.goto.about", label: "About", palette: "pages", keywords: ["about"], run: noop },
        { id: "add.item.Hero", label: "Add Hero", palette: "add", run: noop },
        // Off where it can't go, saying why as the Add panel does (#2037).
        {
          id: "add.item.Text",
          label: "Add Text",
          palette: "add",
          ...availability(reason("add.notHere")),
          run: noop,
        },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /^Search commands/ }));
  },
};

/**
 * The palette when no command matches (UI rules §9.5, #1938): it says so, and offers to search Help
 * for what was typed.
 */
export const PaletteNothingMatches: Story = {
  render: () => <WithCommands commands={COMMANDS} searchHelp={noop} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /^Search commands/ }));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.type(body.getByRole("combobox"), "volcano");
    await expect(body.getByRole("option", { name: "Search Help for “volcano”" })).toBeVisible();
  },
};

/** The palette finding a command by an everyday word: "deploy" for Publish (#1938). */
export const PaletteEverydayWord: Story = {
  render: () => <WithCommands commands={COMMANDS} searchHelp={noop} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /^Search commands/ }));
    await userEvent.type(within(canvasElement.ownerDocument.body).getByRole("combobox"), "deploy");
  },
};

/**
 * A long site's name at 960 px (#1731): cut in the command box, and whole in a tooltip, on
 * pointing at it and on the keyboard's focus.
 */
export const LongSiteName: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={COMMANDS} width={960} siteName={LONG_NAMES.site} />,
};

/**
 * Edit › Undo names the step it will undo (UI rules §8.3, #1739), here a page with a long name at
 * 960 px: the item wraps to a second line inside the menu's width, never cut (§3), and Redo, with
 * nothing to redo, is bare and off.
 */
export const EditMenuUndoNamesStep: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS.map((command) =>
        command.id === COMMAND_IDS.undo
          ? { ...command, fullLabel: `Undo Renamed page “${LONG_NAMES.page}”` }
          : command,
      )}
      width={960}
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("menuitem", { name: "Edit" }));
    // The menus are in a portal on the body.
    const page = within(canvasElement.ownerDocument.body);
    await page.findByRole("menuitem", { name: /^Undo Renamed page/ });
  },
};

/** Off with nothing selected, as the element commands are (#2187). */
const NOTHING_SELECTED = availability(reason("shell.disabled.noSelection"));

/**
 * Edit with nothing selected (#2187; product owner, 9 Dec 2026): a run of items sharing one reason
 * shows it once, under the last. Paste, available, ends Cut and Copy's run, so Duplicate and
 * Delete's says it again.
 */
export const EditMenuNothingSelected: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={[
        ...COMMANDS,
        { id: "edit.cut", label: "Cut", menu: "edit", ...NOTHING_SELECTED, run: noop },
        { id: "edit.copy", label: "Copy", menu: "edit", ...NOTHING_SELECTED, run: noop },
        { id: "edit.paste", label: "Paste", menu: "edit", run: noop },
        { id: "edit.duplicate", label: "Duplicate", menu: "edit", ...NOTHING_SELECTED, run: noop },
        { id: "edit.delete", label: "Delete", menu: "edit", ...NOTHING_SELECTED, run: noop },
      ]}
      width={960}
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("menuitem", { name: "Edit" }));
    // The menus are in a portal on the body.
    const page = within(canvasElement.ownerDocument.body);
    // Each item is described by the reason, shown under the run's last only.
    const cut = await page.findByRole("menuitem", { name: /^Cut/ });
    await expect(cut).toHaveAttribute(
      "aria-description",
      "Nothing selected: select an element first.",
    );
    await expect(page.getAllByText("Nothing selected: select an element first.")).toHaveLength(2);
  },
};

/**
 * The title bar's save status as autosave left it: the real SaveStatus, from a store, below the
 * title bar's clearance as the window sets it.
 */
function savedAs(state: AutosaveState): ReactNode {
  const status = createStore<AutosaveState>()(() => state);
  return (
    <MenuClearance top={TITLE_BAR_HEIGHT}>
      <SaveStatus status={status} />
    </MenuClearance>
  );
}

/**
 * Saved, Saving… and Not saved, one bar under another at 960 px: in words, all three as wide, so
 * Design | Content is at one place (#2515, #2846, UR-16).
 */
export const SaveStatuses: Story = {
  tags: ["wide-window"],
  render: () => (
    <div className="flex flex-col gap-2">
      {(["saved", "saving", "error"] as const).map((status) => (
        <WithCommands
          key={status}
          commands={COMMANDS}
          width={960 - WINDOW_CONTROLS_PX}
          saveStatus={savedAs({ status })}
        />
      ))}
    </div>
  ),
};

/** Clicks "Not saved", so its popover shows the message until it's dismissed (#2447). */
const openNotSaved: Story["play"] = async ({ canvasElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Not saved" }));
  // In a portal on the body. Found, not checked as visible: it fades in.
  await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Not saved" });
};

/**
 * Opens "Not saved" as {@link openNotSaved} does, having first checked, in a browser, what
 * happy-dom can't show: a second click closes it, as its expanded state says; Escape closes it
 * with the focus left on "Not saved", never dropped on the page (#2447).
 */
const notSavedOpensAndCloses: Story["play"] = async (context) => {
  const body = within(context.canvasElement.ownerDocument.body);
  const button = within(context.canvasElement).getByRole("button", { name: "Not saved" });
  await userEvent.click(button);
  await body.findByRole("dialog", { name: "Not saved" });
  await expect(button).toHaveFocus();
  await userEvent.click(button);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(button);
  await body.findByRole("dialog", { name: "Not saved" });
  await userEvent.keyboard("{Escape}");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toHaveFocus();
  await openNotSaved(context);
};

/** A failed save clicked, at 960 px: what went wrong, and that it will be tried again. */
export const SaveFailedOpenAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS}
      width={960}
      saveStatus={savedAs({ status: "error", failure: "unknown" })}
    />
  ),
  play: notSavedOpensAndCloses,
};

/**
 * A save that failed as an older version's copy couldn't be kept (#1525), clicked, at 960 px: its
 * long message in the popover, not across the title bar (#2447).
 */
export const SaveFailedNoCopyOpenAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS}
      width={960}
      saveStatus={savedAs({ status: "error", failure: "no-copy" })}
    />
  ),
  play: openNotSaved,
};

/**
 * A save refused as another site has replaced this one in the window, clicked, at 960 px: that the
 * changes weren't saved, and to open the site again (#2447).
 */
export const SaveFailedNotOpenOpenAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS}
      width={960}
      saveStatus={savedAs({ status: "error", failure: "stale-session" })}
    />
  ),
  play: openNotSaved,
};

/**
 * A save refused as the site's file is write-protected, clicked, at 960 px: the longest message, and
 * that the changes will be lost (#2468).
 */
export const SaveFailedReadOnlyOpenAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS}
      width={960}
      saveStatus={savedAs({ status: "error", failure: "read-only" })}
    />
  ),
  play: openNotSaved,
};

/** A save refused as one of the changes breaks the site, clicked, at 960 px: to undo it (#2468). */
export const SaveFailedInvalidOpenAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={COMMANDS}
      width={960}
      saveStatus={savedAs({ status: "error", failure: "invalid" })}
    />
  ),
  play: openNotSaved,
};
