import type { Meta, StoryObj } from "@storybook/react-vite";
import { ClipboardPasteIcon } from "lucide-react";
import { Button } from "./button.js";
import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from "./command.js";
import { DisabledReason, LabelWithReason, tipWithReason } from "./disabled-reason.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip.js";

const meta = {
  title: "Base/DisabledReason",
  component: DisabledReason,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof DisabledReason>;

export default meta;
type Story = StoryObj<typeof meta>;

const HIDE = "Part of the shared Header: leave it off in Layers.";
const PASTE = "Nothing copied: copy a style first.";

/** A disabled row with its reason, as the renderer's `reasonRow` gives it (#1010). */
const reasonRowProps = (reason: string) => ({
  className: "h-auto min-h-6 py-0.5",
  "aria-description": reason,
});

/** The element menu's start, with two items off and why, at `zoom` (interface text). */
function ElementMenu({ zoom }: { readonly zoom: number }) {
  return (
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost">Header</Button>
      </DropdownMenuTrigger>
      {/* 125% and 150% interface text are the window's zoom: the same here. */}
      <DropdownMenuContent align="start" style={{ zoom }} aria-label={`Element actions ${zoom}`}>
        <DropdownMenuItem>Rename…</DropdownMenuItem>
        <DropdownMenuItem>
          Duplicate
          <DropdownMenuShortcut>Ctrl+D</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled {...reasonRowProps(HIDE)}>
          <LabelWithReason name="Don't Publish" reason={HIDE} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          Copy Style
          <DropdownMenuShortcut>Ctrl+Alt+C</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled {...reasonRowProps(PASTE)}>
          <LabelWithReason name="Paste Style" reason={PASTE} />
          <DropdownMenuShortcut>Ctrl+Alt+V</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A menu's items that are off (UR-11, #1773): each name dimmed, and under it, after the grey info
 * mark, why and what to do, brighter than the name.
 */
export const InAMenu: Story = {
  render: () => (
    <div className="h-80 p-4">
      <ElementMenu zoom={1} />
    </div>
  ),
};

/** The same at 125% interface text. */
export const InAMenuAt125: Story = {
  render: () => (
    <div className="h-80 p-4">
      <ElementMenu zoom={1.25} />
    </div>
  ),
};

/** The same at 150% interface text (UR-5). */
export const InAMenuAt150: Story = {
  render: () => (
    <div className="h-80 p-4">
      <ElementMenu zoom={1.5} />
    </div>
  ),
};

/** A disabled control's tooltip: what it does, then why it's off, with the mark. */
export const InATooltip: Story = {
  parameters: { layout: "centered" },
  render: () => (
    <div className="p-16">
      <Tooltip open>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Paste group" unavailable>
            <ClipboardPasteIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {tipWithReason("Paste group", "Nothing copied: copy a group first.")}
        </TooltipContent>
      </Tooltip>
    </div>
  ),
};

/** The command box: a command that's off shows why, last in its group. */
export const InTheCommandBox: Story = {
  render: () => (
    <div className="p-4">
      <Command className="w-96 border border-border-strong" label="Commands">
        <CommandList>
          <CommandGroup heading="Edit">
            <CommandItem>
              Copy Style
              <CommandShortcut>Ctrl+Alt+C</CommandShortcut>
            </CommandItem>
            <CommandItem disabled {...reasonRowProps(PASTE)}>
              <LabelWithReason name="Paste Style" reason={PASTE} />
              <CommandShortcut>Ctrl+Alt+V</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  ),
};
