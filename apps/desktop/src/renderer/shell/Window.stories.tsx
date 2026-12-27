import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import {
  ArchiveRestoreIcon,
  HistoryIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SquarePlusIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { createStore } from "zustand/vanilla";
import type { AutosaveState } from "../storage/autosave.js";
import { SaveStatus } from "../storage/SaveStatus.js";
import { CommandButton } from "./CommandButton.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, type CommandSpec, createCommandRegistry } from "./commands.js";
import { ModeToggle } from "./ModeToggle.js";
import { createPanelControls, registerPanelCommands } from "./panel-commands.js";
import { PanelRegistryProvider } from "./panel-context.js";
import { createPanelRegistry, type Panel } from "./panels.js";
import { ShellLayout } from "./ShellLayout.js";
import { TitleBar } from "./TitleBar.js";

// The UI1 parity story: the whole window as Bootstrap Studio users know its layout, with sample
// panels standing in for the ones later items add (Add, Layers, Edit, Site, Site Check).

const noop = () => undefined;

/** Everything saved, as autosave says it. */
const SAVED = createStore<AutosaveState>()(() => ({ status: "saved" }));

const COMMANDS: readonly CommandSpec[] = [
  { id: COMMAND_IDS.newSite, label: "New Site…", menu: "file", run: noop },
  { id: COMMAND_IDS.openSite, label: "Open Site…", menu: "file", run: noop },
  { id: COMMAND_IDS.undo, label: "Undo", menu: "edit", run: noop },
  // Off, saying why, as the history area sets it (UR-11).
  {
    id: COMMAND_IDS.redo,
    label: "Redo",
    menu: "edit",
    ...availability(reason("editor.redo.none")),
    run: noop,
  },
  {
    id: COMMAND_IDS.siteCheck,
    label: "Site Check",
    status: "2 to fix · 4 tips",
    shortStatus: "2 to fix",
    run: noop,
  },
  { id: COMMAND_IDS.preview, label: "Preview", menu: "file", run: noop },
  { id: COMMAND_IDS.exportSite, label: "Export Site…", menu: "file", run: noop },
  { id: COMMAND_IDS.publish, label: "Publish…", menu: "file", run: noop },
];

function Placeholder({ children }: { readonly children: ReactNode }) {
  return <div className="p-2 text-xs text-muted-foreground">{children}</div>;
}

function List({ items }: { readonly items: readonly string[] }) {
  return (
    <ul className="p-1">
      {items.map((item, index) => (
        <li
          key={item}
          className={`flex h-6 items-center rounded-sm px-2 text-xs ${index === 1 ? "bg-accent" : ""}`}
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

const PANELS: readonly Panel[] = [
  {
    id: "add",
    slot: "left.top",
    title: "Add",
    // The left column's tabs show only their icons, with these in their tooltips (#898).
    description: "Sections and elements to put on the page.",
    icon: SquarePlusIcon,
    component: () => <List items={["Headers", "Heroes", "Features", "Pricing", "Contact"]} />,
  },
  {
    id: "history",
    slot: "left.bottom",
    title: "Undo History",
    description: "Your recent steps since you opened the site.",
    icon: HistoryIcon,
    component: () => <List items={["Edited Heading text", "Added Hero", "Opened page"]} />,
  },
  {
    id: "versions",
    slot: "left.bottom",
    title: "Version History",
    description: "Saved copies of your whole site.",
    icon: ArchiveRestoreIcon,
    component: () => <List items={["Before the new menu", "Today, 09:15", "Yesterday, 17:40"]} />,
  },
  {
    // Always shown under Add and Undo History (ADR 0011).
    id: "layers",
    slot: "left.lower",
    title: "Layers",
    component: () => <List items={["Header", "Hero", "Heading", "Text", "Footer"]} />,
  },
  {
    id: "edit",
    slot: "right.top",
    title: "Edit",
    component: () => (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        Select an element to edit it
      </div>
    ),
  },
  {
    id: "site",
    slot: "right.bottom",
    title: "Site",
    component: () => <List items={["Home", "About", "Contact"]} />,
  },
  {
    id: "theme",
    slot: "right.bottom",
    title: "Theme",
    component: () => <Placeholder>Theme</Placeholder>,
  },
  {
    id: "check",
    slot: "drawer",
    title: "Site Check",
    component: () => <Placeholder>All good</Placeholder>,
  },
];

/** The strip a collapsed side column leaves, as a share of the stories' 1280 px window. */
const STRIP = (36 / 1280) * 100;

function Window({
  layout = {},
}: {
  /** Remembered sizes, by panel group id: none, the default layout. */
  readonly layout?: Record<string, Record<string, number>>;
}) {
  const [commands] = useState(() => {
    const registry = createCommandRegistry();
    for (const command of COMMANDS) registry.register(command);
    return registry;
  });
  // The panel toggles, as the shell's panel commands register them (#2007).
  const [controls] = useState(() => {
    const made = createPanelControls();
    registerPanelCommands(commands, made);
    return made;
  });
  const [panels] = useState(() => {
    const registry = createPanelRegistry();
    for (const panel of PANELS) registry.register(panel);
    return registry;
  });
  return (
    <CommandRegistryProvider registry={commands}>
      <PanelRegistryProvider registry={panels}>
        <div className="flex h-screen flex-col">
          <TitleBar
            siteName="Bloom Bakery"
            saveStatus={(fit) => <SaveStatus status={SAVED} {...fit} />}
            tools={
              <>
                <ModeToggle mode="design" onModeChange={noop} />
                <div className="mx-0.5 h-5 w-px bg-border" aria-hidden />
                <CommandButton commandId={COMMAND_IDS.toggleLeftPanels} icon={<PanelLeftIcon />} />
                <CommandButton commandId={COMMAND_IDS.toggleDrawer} icon={<PanelBottomIcon />} />
                <CommandButton
                  commandId={COMMAND_IDS.toggleRightPanels}
                  icon={<PanelRightIcon />}
                />
              </>
            }
          />
          <main className="min-h-0 flex-1">
            <ShellLayout
              layout={layout}
              onLayoutChange={noop}
              editorLevel="simple"
              controls={controls}
              center={
                // The page flush at the top of the flat backdrop, with no shadow (LF-2).
                <div className="flex h-full items-start justify-center px-6">
                  <div className="h-3/4 w-3/4 bg-white" />
                </div>
              }
            />
          </main>
        </div>
      </PanelRegistryProvider>
    </CommandRegistryProvider>
  );
}

const meta = {
  title: "Shell/Window",
  component: Window,
  // e2e/visual screenshots stories tagged full-window at 1280×800.
  tags: ["full-window"],
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Window>;

export default meta;
type Story = StoryObj<typeof meta>;

/** UI1 parity: title bar, Add and Undo History left, the canvas, Edit and Site right. */
export const Parity: Story = {};

/**
 * Every part collapsed (#1412): each side column a strip with the button that opens it above its
 * panels' icons, and the bottom panel a bar with its own.
 */
export const Collapsed: Story = {
  args: { layout: { "shell.columns": { left: STRIP, center: 100 - 2 * STRIP, right: STRIP } } },
};
