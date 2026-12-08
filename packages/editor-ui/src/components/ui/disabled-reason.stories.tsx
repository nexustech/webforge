import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import { ClipboardPasteIcon } from "lucide-react";
import { Button, buttonVariants } from "./button.js";
import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from "./command.js";
import { DisabledReason, LabelWithReason, reasonRow, tipWithReason } from "./disabled-reason.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip.js";

const HIDE = reason("canvas.hide.inLayers", { region: "Header" });
const PASTE = reason("edit.pasteStyle.nothingCopied");

const meta = {
  title: "Base/DisabledReason",
  component: DisabledReason,
  parameters: { layout: "fullscreen" },
  // Its text is a reason from reason(key) (#1796); the stories below draw it where it's shown.
  args: { children: PASTE },
} satisfies Meta<typeof DisabledReason>;

export default meta;
type Story = StoryObj<typeof meta>;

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
        <DropdownMenuItem disabled {...reasonRow(HIDE)}>
          <LabelWithReason name="Leave Off the Website" reason={HIDE} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          Copy Style
          <DropdownMenuShortcut>Ctrl+Alt+C</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled {...reasonRow(PASTE)}>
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
          {/* A plain one, aria-disabled as an unavailable Button is: a Button would bring its own
              tooltip under this one. */}
          <button
            type="button"
            aria-label="Paste group"
            aria-disabled="true"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ClipboardPasteIcon />
          </button>
        </TooltipTrigger>
        <TooltipContent>
          {tipWithReason("Paste group", reason("editPanel.group.paste.nothing"))}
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
            <CommandItem disabled {...reasonRow(PASTE)}>
              <LabelWithReason name="Paste Style" reason={PASTE} />
              <CommandShortcut>Ctrl+Alt+V</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  ),
};
