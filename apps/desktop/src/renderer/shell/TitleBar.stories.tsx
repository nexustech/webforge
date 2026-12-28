import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, type EditorLevel, EditorLevelProvider, MenuClearance } from "@webforge/editor-ui";
import type { HistoryState } from "@webforge/history";
import { reason } from "@webforge/i18n";
import { BotIcon, PanelBottomIcon, PanelLeftIcon, PanelRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { TITLE_BAR_HEIGHT } from "../../shared/title-bar.js";
import type { AutosaveState } from "../storage/autosave.js";
import { SaveStatus } from "../storage/SaveStatus.js";
import { LONG_NAMES, longStepLabel } from "../testing/fixtures.js";
import { AdvancedModeMark } from "./AdvancedModeMark.js";
import { CommandButton } from "./CommandButton.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, type CommandSpec, createCommandRegistry } from "./commands.js";
import { ModeToggle } from "./ModeToggle.js";
import { PanelsMenu } from "./PanelsMenu.js";
import { TitleBar, type TitleBarProps } from "./TitleBar.js";
import { TITLE_BAR_FOLDS } from "./title-bar-folds.js";
import { UndoStepsMenu } from "./UndoStepsMenu.js";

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
    run: noop,
  },
  { id: COMMAND_IDS.preview, label: "Preview", menu: "file", run: noop },
  { id: COMMAND_IDS.exportSite, label: "Export Site…", menu: "file", run: noop },
  { id: COMMAND_IDS.publish, label: "Publish…", menu: "file", run: noop },
];

function WithCommands({
  commands,
  undoSteps,
  width,
  siteName = "Bloom Bakery",
  searchHelp,
  level = "simple",
  tools,
  saveStatus = savedAs({ status: "saved" }),
  aiStatus,
  textZoom = 1,
}: {
  readonly commands: readonly CommandSpec[];
  readonly undoSteps?: ReactNode;
  /** The window's width, in pixels: the story's own otherwise. */
  readonly width?: number;
  /** The site's name in the command box. */
  readonly siteName?: string;
  /** Opens Help searching a query, offered when no command matches (#1938). */
  readonly searchHelp?: (query: string) => void;
  /** The editor's level, Simple unless given (#1749). */
  readonly level?: EditorLevel;
  /** Design | Content and what App puts beside it: nothing unless given. */
  readonly tools?: ReactNode;
  /** The save status: "Saved" unless given. */
  readonly saveStatus?: TitleBarProps["saveStatus"];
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
            undoSteps={undoSteps}
            searchHelp={searchHelp}
            tools={tools}
            saveStatus={saveStatus}
            aiStatus={aiStatus}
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

/** The start screen: no site open, so no Undo, Redo, Site Check, Preview, Export or Publish (#1009). */
export const StartScreen: Story = {
  render: () => <WithCommands commands={COMMANDS.filter((command) => START.has(command.id))} />,
};

/**
 * A 960 px window: the menus in one Menu button, Site Check's count only what most needs doing,
 * Preview and Export icons, nothing cut off or over anything else (#1009, #1166).
 */
export const At960: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={COMMANDS} width={960} />,
};

/**
 * A 1280 px window: Site Check shows what it found, and Preview, Export and Publish their names,
 * Publish filled (#1009).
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

/** Site Check found nothing to fix and no tips (#1009): "0 to fix" in a 960 px window (#2475). */
export const NoProblems: Story = {
  tags: ["wide-window"],
  render: () => (
    <div className="flex flex-col gap-2">
      {[1280, 960].map((width) => (
        <WithCommands
          key={width}
          commands={COMMANDS.map((command) =>
            command.id === COMMAND_IDS.siteCheck
              ? { ...command, status: "No problems", shortStatus: "0 to fix" }
              : command,
          )}
          width={width}
        />
      ))}
    </div>
  ),
};

/** The phone preview's commands, as the preview registers them while a phone can open it. */
const PHONE_ON: readonly CommandSpec[] = [
  ...COMMANDS,
  { id: COMMAND_IDS.stopPhonePreview, label: "Stop Phone Preview", menu: "file", run: noop },
  { id: COMMAND_IDS.showPhonePreview, label: "Show Phone Preview…", run: noop },
];

/**
 * A phone can open the preview (3.2): in a wide window the cue says so, with Stop beside it,
 * never wrapping (#1438).
 */
export const PhonePreviewOn: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={PHONE_ON} width={1440} />,
};

/**
 * The phone preview on in a 1366 px window: the cue is the phone's icon, tagged as on, and
 * Publish clear of the window's buttons (#1438).
 */
export const PhonePreviewOnAt1366: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={PHONE_ON} width={1366} />,
};

/** The phone preview on in a 960 px window: the icon, everything else as at 960 (#1438). */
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
    <div className="mx-0.5 h-5 w-px bg-border" aria-hidden />
  </>
);

/** Advanced mode on in a wide window: the mark says "Advanced" (UR-9, #1749). */
export const AdvancedOn: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={ADVANCED_ON} level="advanced" tools={MODES} width={1366} />,
};

/** Advanced mode on in a 960 px window: the mark is its icon, still shown (UR-9, #1749). */
export const AdvancedOnAt960: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={ADVANCED_ON} level="advanced" tools={MODES} width={960} />,
};

/** The mark pressed: its menu offers Use Simple Mode (#1749). */
export const AdvancedMenu: Story = {
  tags: ["wide-window"],
  render: () => <WithCommands commands={ADVANCED_ON} level="advanced" tools={MODES} width={1366} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Advanced" }));
    // In a portal on the body. Found, not checked as visible: it fades in (as Open Recent's).
    await within(canvasElement.ownerDocument.body).findByRole("menuitem", {
      name: "Use Simple Mode",
    });
  },
};

/**
 * A 960 px window with every mark and optional control on: Advanced, the phone preview, and Undo
 * with steps, each whole, none over another (#1749, #1438).
 */
export const EveryMarkAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <WithCommands
      commands={[...PHONE_ON, USE_SIMPLE]}
      level="advanced"
      tools={MODES}
      width={960}
      undoSteps={<UndoStepsMenu state={STEPS} undoTo={() => true} />}
    />
  ),
};

/**
 * Every optional control's commands, the panel buttons' too (each in a menu of its own, so all five
 * have a title), with Site Check's longest count.
 */
const EVERYTHING: readonly CommandSpec[] = [
  ...PHONE_ON.map((command) =>
    command.id === COMMAND_IDS.siteCheck
      ? { ...command, status: "99 to fix · 99 tips", shortStatus: "99 to fix" }
      : command,
  ),
  { id: COMMAND_IDS.toggleLeftPanels, label: "Show or Hide Left Panels", menu: "view", run: noop },
  { id: COMMAND_IDS.toggleDrawer, label: "Show or Hide Bottom Panel", menu: "site", run: noop },
  {
    id: COMMAND_IDS.toggleRightPanels,
    label: "Show or Hide Right Panels",
    menu: "help",
    run: noop,
  },
];

/** What App puts between the search box and Site Check, in `level`'s folds. */
const panelTools = (level: EditorLevel) => (
  <>
    {MODES}
    <div className={TITLE_BAR_FOLDS[level].panelButtons.whole}>
      <CommandButton commandId={COMMAND_IDS.toggleLeftPanels} icon={<PanelLeftIcon />} />
      <CommandButton commandId={COMMAND_IDS.toggleDrawer} icon={<PanelBottomIcon />} />
      <CommandButton commandId={COMMAND_IDS.toggleRightPanels} icon={<PanelRightIcon />} />
    </div>
    <div className={TITLE_BAR_FOLDS[level].panelsMenu.whole}>
      <PanelsMenu />
    </div>
    <div className="mx-0.5 h-5 w-px bg-border" aria-hidden />
  </>
);

/** An AI app's sign, as AiAppsStatus draws it while one is connected. */
const AI_APP = (
  <Button variant="ghost" size="sm" aria-label="Connected: Claude">
    <BotIcon className="text-primary" aria-hidden />
  </Button>
);

/**
 * Advanced mode with every optional control on, at 1280 px (the size the app opens at) and 1440 px,
 * where the bar ran under the window's own buttons (#2475). The story has none of those: each bar is
 * drawn as wide as the room between them.
 */
export const EveryMarkInAdvanced: Story = {
  tags: ["wide-window"],
  render: () => (
    <div className="flex flex-col gap-2">
      {[1280, 1440].map((width) => (
        <WithCommands
          key={width}
          commands={[...EVERYTHING, USE_SIMPLE]}
          level="advanced"
          tools={panelTools("advanced")}
          aiStatus={AI_APP}
          width={width - WINDOW_CONTROLS_PX}
          undoSteps={<UndoStepsMenu state={STEPS} undoTo={() => true} />}
          saveStatus={savedAs({ status: "error", failure: "unknown" })}
        />
      ))}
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

/**
 * Opens Menu › File › Open Recent, from the keyboard as the arrow key opens a submenu: the story's
 * 800 px title bar folds the menus' titles into one Menu button (#1166).
 */
const openRecent = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole("menuitem", { name: "Menu" }));
  // The menus are in a portal on the body; the arrow key opens a submenu.
  const page = within(canvasElement.ownerDocument.body);
  (await page.findByRole("menuitem", { name: "File" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  (await page.findByRole("menuitem", { name: "Open Recent" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  await page.findByRole("menu", { name: "Open Recent" });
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

/** A site's steps so far, the newest a long one (#2708); the last was undone. */
const STEPS = createStore<HistoryState<unknown>>()(() => ({
  entries: [
    "Opened page",
    "Added Hero",
    "Edited Hero title",
    "Changed Hero padding",
    "Added Text",
    longStepLabel(),
    "Deleted Heading",
  ].map((label, index) => ({
    id: `step-${index}`,
    label,
    forward: [],
    inverse: [],
    coalesceKey: null,
    selectionBefore: null,
    selectionAfter: null,
    createdAt: 0,
    updatedAt: 0,
  })),
  cursor: 6,
  canUndo: true,
  canRedo: true,
  transaction: null,
}));

/** Opens the arrow beside Undo; the long step is the newest, so first. */
const openUndoSteps = async (canvasElement: HTMLElement) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Undo several steps" }));
  return within(canvasElement.ownerDocument.body).findByRole("menuitem", {
    name: /^Changed Site Settings/,
  });
};

/** The arrow beside Undo open: the latest steps to undo back to (UX-16). */
export const UndoSteps: Story = {
  render: () => (
    <WithCommands
      commands={COMMANDS}
      undoSteps={<UndoStepsMenu state={STEPS} undoTo={() => true} />}
    />
  ),
  play: async ({ canvasElement }) => {
    await openUndoSteps(canvasElement);
  },
};

/**
 * The long step pointed at (#2708): cut at the menu's width, which can't grow, it shows whole in
 * a tooltip beside the menu, clear of the steps above and below it.
 */
export const UndoStepsLongStep: Story = {
  ...UndoSteps,
  play: async ({ canvasElement }) => {
    await userEvent.hover(await openUndoSteps(canvasElement));
    const tooltip = await within(canvasElement.ownerDocument.body).findByRole("tooltip");
    await expect(tooltip).toHaveTextContent(longStepLabel());
  },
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
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("menuitem", { name: "Menu" }));
    // The menus are in a portal on the body; the arrow key opens a submenu.
    const page = within(canvasElement.ownerDocument.body);
    (await page.findByRole("menuitem", { name: "Edit" })).focus();
    await userEvent.keyboard("{ArrowRight}");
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
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("menuitem", { name: "Menu" }));
    const page = within(canvasElement.ownerDocument.body);
    (await page.findByRole("menuitem", { name: "Edit" })).focus();
    await userEvent.keyboard("{ArrowRight}");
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
function savedAs(state: AutosaveState): TitleBarProps["saveStatus"] {
  const status = createStore<AutosaveState>()(() => state);
  return (fit) => (
    <MenuClearance top={TITLE_BAR_HEIGHT}>
      <SaveStatus status={status} {...fit} />
    </MenuClearance>
  );
}

/** Saved, Saving… and Not saved, one bar under another. */
function EachStatus(props: Omit<Parameters<typeof WithCommands>[0], "saveStatus">) {
  return (
    <div className="flex flex-col gap-2">
      {(["saved", "saving", "error"] as const).map((status) => (
        <WithCommands key={status} {...props} saveStatus={savedAs({ status })} />
      ))}
    </div>
  );
}

/**
 * Each save status in a 1366 px window: in words, "Not saved" with its mark, after Redo so none
 * moves Undo (#2514, #2515, #2846).
 */
export const SaveStatusesAt1366: Story = {
  tags: ["wide-window"],
  render: () => <EachStatus commands={COMMANDS} width={1366} />,
};

/**
 * Each in a 960 px window with Design | Content and the panel buttons: still in words, the site's
 * name whole beside them (#2515). Drawn as wide as the room between the window's own buttons.
 */
export const SaveStatusesAt960: Story = {
  tags: ["wide-window"],
  render: () => (
    <EachStatus
      commands={EVERYTHING}
      tools={panelTools("simple")}
      width={960 - WINDOW_CONTROLS_PX}
    />
  ),
};

/**
 * Each on a 1024 px screen with the interface's text at 125%, the least room there is, and a long
 * site name: its mark, all three as wide (#2515).
 */
export const SaveStatusesAt1024Text125: Story = {
  tags: ["wide-window"],
  render: () => (
    <EachStatus
      commands={EVERYTHING}
      tools={panelTools("simple")}
      width={1024 - WINDOW_CONTROLS_PX}
      siteName={LONG_NAMES.site}
      textZoom={1.25}
    />
  ),
};

/**
 * The words while the site's name shows whole, and the mark where a longer one needs their room
 * (#2514): the one bar's site renamed.
 */
export const SaveStatusRenamed: Story = {
  tags: ["wide-window"],
  render: () => (
    <div className="flex flex-col gap-2">
      {["Rosa's", LONG_NAMES.site].map((siteName) => (
        <WithCommands
          key={siteName}
          commands={EVERYTHING}
          tools={panelTools("simple")}
          width={960}
          siteName={siteName}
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
