import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog.js";
import { Button, type ButtonProps } from "./button.js";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "./command.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog.js";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "./menubar.js";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./resizable.js";
import { ScrollArea, ScrollBar } from "./scroll-area.js";
import { Toaster, toast } from "./sonner.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs.js";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group.js";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  WithTooltip,
} from "./tooltip.js";

const NOTHING_CHANGED = reason("editPanel.group.reset.nothing");
const WRITE_FIRST = reason("help.report.writeFirst");
const FULL = reason("publish.destinations.failed.full", { max: 10 });

// Test content is not UI text; the UI-string guard skips test files.

afterEach(() => {
  cleanup();
});

describe("Button", () => {
  it("is a non-submitting button with the compact size by default", () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("h-7");
  });

  it("applies variants and sizes, and renders its child with asChild", () => {
    render(
      <>
        <Button variant="destructive" size="icon">
          X
        </Button>
        <Button asChild variant="link">
          <a href="#help">Help</a>
        </Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "X" }).className).toContain("bg-destructive");
    const link = screen.getByRole("link", { name: "Help" });
    expect(link.className).toContain("text-info");
    expect(link.hasAttribute("type")).toBe(false);
  });

  // #2678: a label that wraps, with its size's height as a minimum, never a fixed one.
  describe("wrap", () => {
    /** The button's classes, one each. */
    const classesOf = (name: string): readonly string[] =>
      screen.getByRole("button", { name }).className.split(/\s+/);

    // Every size, by a record of the size type: a size added without a row here doesn't compile,
    // and one added without a `wrap` rule in `buttonVariants` fails its row here.
    const MINIMUM: Record<NonNullable<ButtonProps["size"]>, readonly string[]> = {
      default: ["h-auto", "min-h-7", "py-1"],
      sm: ["h-auto", "min-h-7", "py-1"],
      icon: ["size-auto", "min-h-7", "min-w-7"],
      "icon-sm": ["size-auto", "min-h-7", "min-w-7"],
    };

    it.each(Object.entries(MINIMUM))("wraps at size %s, its height a minimum", (size, minimum) => {
      render(
        <Button size={size as keyof typeof MINIMUM} wrap>
          Label
        </Button>,
      );
      const classes = classesOf("Label");
      expect(classes).toEqual(
        expect.arrayContaining(["whitespace-normal", "[overflow-wrap:anywhere]", ...minimum]),
      );
      expect(classes).not.toContain("whitespace-nowrap");
      expect(classes.filter((each) => /^(h|size)-\d/.test(each))).toEqual([]);
    });

    it("doesn't wrap unless asked", () => {
      render(<Button>Label</Button>);
      const classes = classesOf("Label");
      expect(classes).toContain("whitespace-nowrap");
      expect(classes).not.toContain("h-auto");
      expect(classes).not.toContain("min-h-7");
    });

    it("gives way to a caller's larger minimum and padding, as the start screen's", () => {
      render(
        <Button wrap className="min-h-10 px-4 py-2">
          Label
        </Button>,
      );
      const classes = classesOf("Label");
      expect(classes).toEqual(expect.arrayContaining(["min-h-10", "py-2", "px-4"]));
      expect(classes).not.toContain("min-h-7");
      expect(classes).not.toContain("py-1");
      expect(classes).not.toContain("px-2.5");
    });
  });

  // #2695: a link owns its height and padding, whatever its size, so no caller takes them off.
  describe("link", () => {
    const classesOf = (name: string): readonly string[] =>
      screen.getByRole("button", { name }).className.split(/\s+/);

    it.each(["default", "sm"] as const)(
      "has no padding and a 24.5 px minimum at size %s",
      (size) => {
        render(
          <Button variant="link" size={size}>
            Label
          </Button>,
        );
        const classes = classesOf("Label");
        expect(classes).toEqual(expect.arrayContaining(["h-auto", "min-h-7", "p-0"]));
        expect(classes.filter((each) => /^(h-\d|p[xy]?-[1-9])/.test(each))).toEqual([]);
      },
    );

    it("takes only its text size from a size", () => {
      render(
        <Button variant="link" size="sm">
          Label
        </Button>,
      );
      expect(classesOf("Label")).toContain("text-xs");
    });

    it("wraps with no room added above and below its lines", () => {
      render(
        <Button variant="link" size="sm" wrap>
          Label
        </Button>,
      );
      const classes = classesOf("Label");
      expect(classes).toEqual(
        expect.arrayContaining(["whitespace-normal", "[overflow-wrap:anywhere]", "min-h-7", "p-0"]),
      );
      expect(classes).not.toContain("py-1");
      expect(classes).not.toContain("whitespace-nowrap");
    });

    it("keeps a caller's place in a sentence", () => {
      render(
        <Button variant="link" className="-my-1 align-baseline">
          Label
        </Button>,
      );
      expect(classesOf("Label")).toEqual(
        expect.arrayContaining(["-my-1", "align-baseline", "min-h-7", "p-0"]),
      );
    });
  });
});

describe("Tabs", () => {
  it("switches content with the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="add">
        <TabsList>
          <TabsTrigger value="add">Add</TabsTrigger>
          <TabsTrigger value="layers">Layers</TabsTrigger>
        </TabsList>
        <TabsContent value="add">Add content</TabsContent>
        <TabsContent value="layers">Layers content</TabsContent>
      </Tabs>,
    );
    expect(screen.getByRole("tabpanel").textContent).toBe("Add content");
    await user.click(screen.getByRole("tab", { name: "Add" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tabpanel").textContent).toBe("Layers content");
    expect(screen.getByRole("tab", { name: "Layers" }).getAttribute("data-state")).toBe("active");
  });

  it("lifts a strip's active tab, and fills a side list's chosen row with the accent (#524, #564)", () => {
    const list = (orientation: "horizontal" | "vertical") =>
      render(
        <Tabs defaultValue="a" orientation={orientation}>
          <TabsList>
            <TabsTrigger value="a">{orientation}</TabsTrigger>
          </TabsList>
        </Tabs>,
      );
    list("horizontal");
    list("vertical");
    const strip = screen.getByRole("tab", { name: "horizontal" });
    const side = screen.getByRole("tab", { name: "vertical" });

    // Each style answers to its own orientation only: a side list's accent fill must not be
    // painted over by the strip's gradient, a background image (#564).
    expect(strip.getAttribute("data-orientation")).toBe("horizontal");
    expect(side.getAttribute("data-orientation")).toBe("vertical");
    for (const tab of [strip, side]) {
      const active = tab.className.split(" ").filter((name) => name.includes("[state=active]"));
      expect(
        active.every(
          (name) =>
            name.startsWith("data-[orientation=horizontal]:") ||
            name.startsWith("data-[orientation=vertical]:"),
        ),
        tab.className,
      ).toBe(true);
    }
    expect(side.className).toContain("data-[orientation=vertical]:data-[state=active]:bg-accent");
    expect(strip.className).toContain(
      "data-[orientation=horizontal]:data-[state=active]:bg-linear-to-b",
    );
  });
});

describe("ToggleGroup", () => {
  it("chooses one option", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <ToggleGroup type="single" defaultValue="desktop" onValueChange={onValueChange}>
        <ToggleGroupItem value="desktop">Desktop</ToggleGroupItem>
        <ToggleGroupItem value="mobile">Mobile</ToggleGroupItem>
      </ToggleGroup>,
    );
    await user.click(screen.getByRole("radio", { name: "Mobile" }));
    expect(onValueChange).toHaveBeenCalledWith("mobile");
  });

  it("keeps an unavailable option reachable, saying why, and doesn't choose it (#2187)", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <ToggleGroup type="single" defaultValue="desktop" onValueChange={onValueChange}>
        <ToggleGroupItem value="desktop">Desktop</ToggleGroupItem>
        <ToggleGroupItem value="mobile" unavailable={NOTHING_CHANGED}>
          Mobile
        </ToggleGroupItem>
      </ToggleGroup>,
    );
    const mobile = screen.getByRole("radio", { name: "Mobile" });
    expect(mobile.getAttribute("aria-disabled")).toBe("true");
    expect(mobile.hasAttribute("disabled")).toBe(false);
    await user.click(mobile);
    await user.keyboard(" ");
    expect(onValueChange).not.toHaveBeenCalled();
    await user.hover(mobile);
    expect((await screen.findByRole("tooltip")).textContent).toContain(NOTHING_CHANGED);
  });

  it("keeps an option that goes off and on, with no tooltip of its own, the same element (#2187)", () => {
    const options = (off: boolean) => (
      <ToggleGroup type="single" defaultValue="desktop">
        <ToggleGroupItem value="desktop">Desktop</ToggleGroupItem>
        <ToggleGroupItem value="mobile" unavailable={off && NOTHING_CHANGED}>
          Mobile
        </ToggleGroupItem>
      </ToggleGroup>
    );
    const view = render(options(false));
    const mobile = screen.getByRole("radio", { name: "Mobile" });
    view.rerender(options(true));
    expect(screen.getByRole("radio", { name: "Mobile" })).toBe(mobile);
    expect(mobile.getAttribute("aria-disabled")).toBe("true");
  });

  it("can't be turned off without a reason: a bare disabled doesn't compile (#2187)", () => {
    render(
      <ToggleGroup type="single">
        {/* @ts-expect-error: off only through `unavailable`, which takes a reason. */}
        <ToggleGroupItem value="desktop" disabled>
          Desktop
        </ToggleGroupItem>
      </ToggleGroup>,
    );
    expect(screen.getByRole("radio", { name: "Desktop" })).toBeDefined();
  });
});

describe("Dialog", () => {
  it("opens, has a translated close button, and closes", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Page Settings</DialogTitle>
            <DialogDescription>Title and description</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Done</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Page Settings" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: t("ui.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can leave out the close button", () => {
    render(
      <Dialog open>
        <DialogContent showClose={false} aria-describedby={undefined}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.queryByRole("button", { name: t("ui.close") })).toBeNull();
  });
});

describe("AlertDialog", () => {
  it("confirms with the action and focuses Cancel first", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button>Delete page</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete page?</AlertDialogTitle>
            <AlertDialogDescription>You can undo this.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await user.click(screen.getByRole("button", { name: "Delete page" }));
    expect(screen.getByRole("alertdialog", { name: "Delete page?" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Cancel");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("DropdownMenu", () => {
  it("shows items, checkbox and radio items, and runs the chosen item", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Publish</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Destinations</DropdownMenuLabel>
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={onSelect}>
              Publish now<DropdownMenuShortcut>Ctrl+P</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem inset variant="destructive">
              Remove
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked>Open when done</DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value="netlify">
            <DropdownMenuRadioItem value="netlify">Netlify</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub open>
            <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Settings</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByRole("menuitemcheckbox", { name: "Open when done" })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "Netlify" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Remove" }).getAttribute("data-variant")).toBe(
      "destructive",
    );
    expect(screen.getByRole("menuitem", { name: "Settings" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: /Publish now/ }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("turns an item off with its reason, every kind of item: described by it, never chosen (#2251)", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Publish</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem unavailable={NOTHING_CHANGED} onSelect={onSelect}>
            Republish
          </DropdownMenuItem>
          <DropdownMenuCheckboxItem unavailable={NOTHING_CHANGED} checked>
            Open when done
          </DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value="netlify">
            <DropdownMenuRadioItem unavailable={NOTHING_CHANGED} value="netlify">
              Netlify
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger unavailable={NOTHING_CHANGED}>More</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Settings</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem unavailable={false}>Settings</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole("button", { name: "Publish" }));
    for (const item of [
      screen.getByRole("menuitem", { name: "Republish" }),
      screen.getByRole("menuitemcheckbox", { name: "Open when done" }),
      screen.getByRole("menuitemradio", { name: "Netlify" }),
      screen.getByRole("menuitem", { name: "More" }),
    ]) {
      expect(item.getAttribute("aria-disabled")).toBe("true");
      expect(item.getAttribute("aria-description")).toBe(NOTHING_CHANGED);
    }
    await user.click(screen.getByRole("menuitem", { name: "Republish" }));
    expect(onSelect).not.toHaveBeenCalled();
    // Available, it's an ordinary item.
    const settings = screen.getByRole("menuitem", { name: "Settings" });
    expect(settings.hasAttribute("aria-disabled")).toBe(false);
    expect(settings.hasAttribute("aria-description")).toBe(false);
  });
});

describe("Menubar", () => {
  it("opens a menu from the bar", async () => {
    const user = userEvent.setup();
    render(
      <Menubar>
        <MenubarMenu>
          <MenubarTrigger>View</MenubarTrigger>
          <MenubarContent>
            <MenubarItem>
              Reset Panels<MenubarShortcut>Ctrl+0</MenubarShortcut>
            </MenubarItem>
            <MenubarItem inset variant="destructive">
              Close
            </MenubarItem>
            <MenubarSeparator />
            <MenubarCheckboxItem checked>Advanced mode</MenubarCheckboxItem>
            <MenubarSub open>
              <MenubarSubTrigger>Theme</MenubarSubTrigger>
              <MenubarSubContent>
                <MenubarItem>Dark</MenubarItem>
              </MenubarSubContent>
            </MenubarSub>
          </MenubarContent>
        </MenubarMenu>
      </Menubar>,
    );
    await user.click(screen.getByRole("menuitem", { name: "View" }));
    expect(screen.getByRole("menuitem", { name: /Reset Panels/ })).toBeTruthy();
    expect(screen.getByRole("menuitemcheckbox", { name: "Advanced mode" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Dark" })).toBeTruthy();
  });
});

describe("menu items", () => {
  it("can't be turned off without a reason: a bare disabled doesn't compile (#2251)", () => {
    // Types only: drawn, these would need their menus around them.
    const items = () => (
      <>
        {/* @ts-expect-error: off only through `unavailable`, which takes a reason. */}
        <DropdownMenuItem disabled>Cut</DropdownMenuItem>
        {/* @ts-expect-error: nor `disabled={false}`. */}
        <DropdownMenuItem disabled={false}>Copy</DropdownMenuItem>
        {/* @ts-expect-error: a submenu's trigger too. */}
        <DropdownMenuSubTrigger disabled>Move to Folder</DropdownMenuSubTrigger>
        {/* @ts-expect-error: a checkbox item too. */}
        <DropdownMenuCheckboxItem disabled>Hidden</DropdownMenuCheckboxItem>
        {/* @ts-expect-error: a menu bar's item. */}
        <MenubarItem disabled>Undo</MenubarItem>
        <DropdownMenuItem unavailable={reason("editor.undo.none")}>Undo</DropdownMenuItem>
      </>
    );
    expect(items).toBeTypeOf("function");
  });
});

describe("Command", () => {
  it("filters commands as you type and runs the chosen one", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Command>
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandEmpty>Nothing found</CommandEmpty>
          <CommandGroup heading="Pages">
            <CommandItem onSelect={onSelect}>
              Add page<CommandShortcut>Ctrl+N</CommandShortcut>
            </CommandItem>
            <CommandItem>Reset Panels</CommandItem>
          </CommandGroup>
          <CommandSeparator />
        </CommandList>
      </Command>,
    );
    await user.type(screen.getByRole("combobox"), "add");
    expect(screen.queryByRole("option", { name: "Reset Panels" })).toBeNull();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("option", { name: /Add page/ }));
    expect(onSelect).toHaveBeenCalledTimes(2);
    await user.type(screen.getByRole("combobox"), "zzz");
    expect(screen.getByText("Nothing found")).toBeTruthy();
  });
});

describe("Tooltip", () => {
  it("shows its text when the trigger is focused", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button>Undo</Button>
          </TooltipTrigger>
          <TooltipContent>Undo the last change</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    await act(async () => {
      screen.getByRole("button", { name: "Undo" }).focus();
    });
    expect(await screen.findByRole("tooltip")).toBeTruthy();
  });

  it("stays shut for focus the keyboard didn't give, such as a dialog's after a click (5.5)", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button>Publish…</Button>
          </TooltipTrigger>
          <TooltipContent>Publish your site</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const button = screen.getByRole("button", { name: "Publish…" });
    const matches = button.matches.bind(button);
    // As Chromium answers after a click: the focus isn't the keyboard's.
    vi.spyOn(button, "matches").mockImplementation((selector) =>
      selector === ":focus-visible" ? false : matches(selector),
    );
    await act(async () => {
      button.focus();
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("is a button's tooltip prop, with no provider above and no title (#1011)", async () => {
    render(
      <Button size="icon" aria-label="Rotate" tooltip="Rotate the device">
        R
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Rotate" });
    expect(button.hasAttribute("title")).toBe(false);
    await act(async () => {
      button.focus();
    });
    expect((await screen.findByRole("tooltip")).textContent).toBe("Rotate the device");
  });

  it("can't be turned off without a reason: a bare disabled doesn't compile (#2187)", () => {
    render(
      <>
        {/* @ts-expect-error: off only through `unavailable`, which takes a reason. */}
        <Button disabled>Undo</Button>
        {/* @ts-expect-error: nor `disabled={false}`, kept by a button that's never off. */}
        <Button disabled={false}>Redo</Button>
      </>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("keeps a button that can be off in its wrapper, available or not (#1011, #2187)", () => {
    const view = render(
      <Button size="icon" aria-label="Move Up" tooltip="Move Up" unavailable={false}>
        U
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Move Up" });
    expect(button.parentElement?.tagName).toBe("SPAN");
    view.rerender(
      <Button size="icon" aria-label="Move Up" tooltip="Move Up" unavailable={NOTHING_CHANGED}>
        U
      </Button>,
    );
    // The same element: going off didn't remount it.
    expect(screen.getByRole("button", { name: "Move Up" })).toBe(button);
  });

  it("describes a button in a wrapper by its tooltip while it's open, and keeps the description (#1672)", async () => {
    render(
      <Button size="icon" aria-label="Copy" tooltip="Copy (Ctrl+C)" unavailable={false}>
        C
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Copy" });
    expect(button.hasAttribute("aria-describedby")).toBe(false);
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await screen.findByRole("tooltip");
    // The button, not only the wrapper Radix describes: it's what a screen reader is on.
    const description = document.getElementById(button.getAttribute("aria-describedby") ?? "");
    expect(description?.textContent).toBe("Copy (Ctrl+C)");
    // Leaving it, the description stays in the page and only stops describing it: removed as the
    // focus moved on, it threw a dialog's focus back to the dialog (#1672).
    await userEvent.tab();
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(button.hasAttribute("aria-describedby")).toBe(false);
    expect(description?.isConnected).toBe(true);
  });

  it("places a button by its tooltip's wrapper while it has one, else by itself (#2187)", () => {
    render(
      <div>
        <Button place="ml-auto" className="gap-3" unavailable={false}>
          Add
        </Button>
        <Button place="self-start" className="gap-3">
          Browse
        </Button>
      </div>,
    );
    // Its wrapper takes its place in the row: on the button, `ml-auto` would push nothing.
    const add = screen.getByRole("button", { name: "Add" });
    expect(add.parentElement?.classList.contains("ml-auto")).toBe(true);
    expect(add.classList.contains("ml-auto")).toBe(false);
    expect(add.classList.contains("gap-3")).toBe(true);
    // With no wrapper, the button itself.
    const browse = screen.getByRole("button", { name: "Browse" });
    expect(browse.classList.contains("self-start")).toBe(true);
    expect(browse.classList.contains("gap-3")).toBe(true);
  });

  it("keeps an unavailable button reachable, saying why, and ignores its clicks (#1517)", async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    const view = render(
      <Button unavailable={NOTHING_CHANGED} onClick={onClick}>
        Reset
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Reset" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    // The reason is its description before any tooltip opens, so the keyboard reaches it.
    const description = document.getElementById(button.getAttribute("aria-describedby") ?? "");
    expect(description?.textContent).toBe(NOTHING_CHANGED);
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
    view.rerender(
      <Button unavailable={false} onClick={onClick}>
        Reset
      </Button>,
    );
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is unavailable only with a reason from reason(), never a bare true or text written out (#1796, #2023)", () => {
    render(
      <>
        {/* @ts-expect-error: "Type 'true' is not assignable to type 'false | DisabledReasonText'": a control that's off says why (UR-11). */}
        <Button unavailable>Undo</Button>
        {/* @ts-expect-error: "Type 'string' is not assignable to type 'false | DisabledReasonText'": a reason comes from reason(key) only. */}
        <Button unavailable="Nothing to undo.">Redo</Button>
        <Button tooltip="Undo (Ctrl+Z)">Cut</Button>
      </>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("stays unavailable with an empty reason: only false or none makes it available (#2023)", async () => {
    const onClick = vi.fn();
    render(
      <Button unavailable={"" as DisabledReasonText} onClick={onClick}>
        Reset
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Reset" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await userEvent.setup().click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows what it does, why it's off, or both, what it does first (#2023)", async () => {
    const tip = "Every button takes the theme's colours again.";
    const reset = (off: boolean) => (
      <Button tooltip={tip} unavailable={off && NOTHING_CHANGED}>
        Reset
      </Button>
    );
    const view = render(reset(false));
    const button = screen.getByRole("button", { name: "Reset" });
    const description = () =>
      document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;
    // What it does alone, while it's available.
    await act(async () => {
      button.focus();
    });
    expect((await screen.findByRole("tooltip")).textContent).toBe(tip);

    // Both while it's off: what it does, then why, as tipWithReason says them, on the same button.
    view.rerender(reset(true));
    expect(screen.getByRole("button", { name: "Reset" })).toBe(button);
    expect(description()).toBe(`${tip} ${NOTHING_CHANGED}`);

    // Why alone, where it has no tooltip.
    view.rerender(<Button unavailable={NOTHING_CHANGED}>Reset</Button>);
    expect(description()).toBe(NOTHING_CHANGED);
  });

  it("says why only while unavailable, without remounting the button as the reason comes and goes (#1451)", async () => {
    const user = userEvent.setup();
    const button = (off: boolean) => <Button unavailable={off && WRITE_FIRST}>Copy</Button>;
    const view = render(button(true));
    const copy = screen.getByRole("button", { name: "Copy" });
    const describedBy = () => copy.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy())?.textContent).toBe(WRITE_FIRST);

    view.rerender(button(false));
    // The same element, now described by nothing, and with no tooltip to open.
    expect(screen.getByRole("button", { name: "Copy" })).toBe(copy);
    expect(copy.getAttribute("aria-disabled")).toBe("false");
    expect(copy.hasAttribute("aria-describedby")).toBe(false);
    await user.hover(copy);
    await user.tab();
    expect(screen.queryByRole("tooltip")).toBeNull();

    view.rerender(button(true));
    expect(screen.getByRole("button", { name: "Copy" })).toBe(copy);
    expect(document.getElementById(describedBy())?.textContent).toBe(WRITE_FIRST);
  });

  it("holds a menu's trigger closed while unavailable, to the pointer and the keyboard (#1451)", async () => {
    const user = userEvent.setup();
    const menu = (off: boolean) => (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button unavailable={off && FULL}>Add Destination</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Netlify…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
    const view = render(menu(true));
    const trigger = screen.getByRole("button", { name: "Add Destination" });
    await user.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
    trigger.focus();
    for (const key of ["{Enter}", " ", "{ArrowDown}"]) {
      await user.keyboard(key);
      expect(screen.queryByRole("menu"), key).toBeNull();
    }

    view.rerender(menu(false));
    await user.click(trigger);
    expect(screen.getByRole("menuitem", { name: "Netlify…" })).toBeTruthy();
  });

  it("keeps a button with a tooltip working as a menu's trigger (#1011)", async () => {
    render(
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="icon" aria-label="Add" tooltip="Add">
            +
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Link</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("menuitem", { name: "Link" })).toBeTruthy();
  });

  it("gives a toggle's option a tooltip, keeping its own on or off (#1011)", async () => {
    render(
      <ToggleGroup type="single" value="mobile">
        <ToggleGroupItem value="desktop" aria-label="Desktop" tooltip="Desktop (Ctrl+1)">
          D
        </ToggleGroupItem>
        <ToggleGroupItem value="mobile" aria-label="Mobile" tooltip="Mobile (Ctrl+3)">
          M
        </ToggleGroupItem>
      </ToggleGroup>,
    );
    const mobile = screen.getByRole("radio", { name: "Mobile" });
    expect(mobile.getAttribute("data-state")).toBe("on");
    expect(mobile.hasAttribute("title")).toBe(false);
    await userEvent.hover(mobile);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Mobile (Ctrl+3)");
    // The tooltip's trigger sets `data-state` too ("delayed-open"): the option's must win.
    expect(mobile.getAttribute("data-state")).toBe("on");
  });

  it("shows a tooltip on any element, and on a cut-short one only when it's cut (#1011)", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <WithTooltip tooltip="Locked">
          <span>L</span>
        </WithTooltip>
        <WithTooltip tooltip="Published to example.com" whenCut>
          <p className="truncate">Published to example.com</p>
        </WithTooltip>
      </TooltipProvider>,
    );
    // Its text fits (a test's page lays nothing out): no tooltip, even after a while.
    await userEvent.hover(screen.getByText("Published to example.com"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("tooltip")).toBeNull();
    await userEvent.hover(screen.getByText("L"));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Locked");
  });

  it("opens a cut text's tooltip on the keyboard's focus of the control round it (#1731)", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <button type="button">
          <WithTooltip tooltip="Hightown Plumbing, Heating and Bathrooms" whenCut>
            <span className="truncate">Hightown Plumbing, Heating and Bathrooms</span>
          </WithTooltip>
        </button>
        <button type="button">
          <WithTooltip tooltip="Rosa's Bakery" whenCut>
            <span className="truncate">Rosa's Bakery</span>
          </WithTooltip>
        </button>
      </TooltipProvider>,
    );
    // A test's page lays nothing out: cut the first one short by hand.
    const name = screen.getByText("Hightown Plumbing, Heating and Bathrooms");
    Object.defineProperty(name, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(name, "clientWidth", { configurable: true, value: 200 });
    const [cut, fits] = screen.getAllByRole("button");

    await user.tab();
    expect(document.activeElement).toBe(cut);
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Hightown Plumbing, Heating and Bathrooms",
    );
    // Gone as the focus leaves, and none for the one that fits.
    await user.tab();
    expect(document.activeElement).toBe(fits);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("tooltip")).toBeNull();
    // A click's focus opens none in the app (`:focus-visible`), which a test's page can't tell.
  });

  it("keeps a cut text's tooltip on the keyboard's focus as its text or its control is swapped", async () => {
    const user = userEvent.setup();
    const NAME = "Hightown Plumbing, Heating and Bathrooms";
    const Row = ({ strong, control }: { readonly strong: boolean; readonly control: string }) => (
      <TooltipProvider delayDuration={0}>
        <button type="button" key={control}>
          <WithTooltip tooltip={NAME} whenCut>
            {strong ? (
              <strong className="truncate">{NAME}</strong>
            ) : (
              <span className="truncate">{NAME}</span>
            )}
          </WithTooltip>
        </button>
        <button type="button">After</button>
      </TooltipProvider>
    );
    const cutShort = () => {
      const name = screen.getByText(NAME);
      Object.defineProperty(name, "scrollWidth", { configurable: true, value: 400 });
      Object.defineProperty(name, "clientWidth", { configurable: true, value: 200 });
    };
    const opensOnTab = async () => {
      await user.tab();
      expect((await screen.findByRole("tooltip")).textContent).toBe(NAME);
      await user.tab();
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.queryByRole("tooltip")).toBeNull();
      (document.activeElement as HTMLElement | null)?.blur();
    };
    const { rerender } = render(<Row strong={false} control="first" />);
    // Another element for the text, under the same control.
    rerender(<Row strong control="first" />);
    cutShort();
    await opensOnTab();
    // Another control round it.
    rerender(<Row strong control="second" />);
    cutShort();
    await opensOnTab();
  });
});

describe("ScrollArea", () => {
  it("renders its content in a viewport, with an optional horizontal bar", () => {
    render(
      <ScrollArea className="h-10" type="always">
        <p>Long content</p>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>,
    );
    expect(
      screen.getByText("Long content").closest("[data-slot=scroll-area-viewport]"),
    ).toBeTruthy();
  });
});

describe("Resizable", () => {
  it("lays out panels with a keyboard-operable separator", () => {
    render(
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize="30%">Left</ResizablePanel>
        <ResizableHandle />
        <ResizablePanel>Canvas</ResizablePanel>
      </ResizablePanelGroup>,
    );
    expect(screen.getByText("Left")).toBeTruthy();
    expect(screen.getByRole("separator")).toBeTruthy();
  });

  /** A handle between two panels, its pointer capture recorded rather than taken. */
  function handleWithCapture(props: { disabled?: boolean; onPointerDown?: () => void } = {}) {
    render(
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize="30%">Left</ResizablePanel>
        <ResizableHandle {...props} />
        <ResizablePanel>Canvas</ResizablePanel>
      </ResizablePanelGroup>,
    );
    const handle = screen.getByRole("separator");
    const capture = vi.fn();
    handle.setPointerCapture = capture;
    return { handle, capture };
  }

  it("holds the pointer from a press with the main button, so a first move onto a frame keeps the drag (#1918)", () => {
    const onPointerDown = vi.fn();
    const { handle, capture } = handleWithCapture({ onPointerDown });
    fireEvent.pointerDown(handle, { button: 0, pointerId: 7 });
    expect(capture).toHaveBeenCalledWith(7);
    // A press handler given to it still runs.
    expect(onPointerDown).toHaveBeenCalledTimes(1);
  });

  it("leaves the pointer free on another button's press, a press with a modifier, or a disabled handle", () => {
    const { handle, capture } = handleWithCapture();
    fireEvent.pointerDown(handle, { button: 2, pointerId: 1 });
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      fireEvent.pointerDown(handle, { button: 0, pointerId: 1, [modifier]: true });
    }
    expect(capture).not.toHaveBeenCalled();
    cleanup();
    const disabled = handleWithCapture({ disabled: true });
    fireEvent.pointerDown(disabled.handle, { button: 0, pointerId: 1 });
    expect(disabled.capture).not.toHaveBeenCalled();
  });
});

// A toast closed as a test ends is waited out by the project's setup file (#1477, #1487).
describe("Toaster", () => {
  it("shows toasts with an action", async () => {
    const onUndo = vi.fn();
    render(<Toaster theme="light" />);
    act(() => {
      toast("Deleted Heading", { action: { label: "Undo", onClick: onUndo } });
    });
    expect(await screen.findByText("Deleted Heading")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledOnce();
    // Its action closes the toast, which then leaves (perhaps already, on a slow machine).
    await waitFor(() => expect(screen.queryByText("Deleted Heading")).toBeNull());
  });

  it("names a waiting toast's close button in the app's words (#1512)", async () => {
    render(<Toaster theme="light" />);
    act(() => {
      toast("Opened in your browser", { duration: Number.POSITIVE_INFINITY, closeButton: true });
    });
    expect(await screen.findByText("Opened in your browser")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText("Opened in your browser")).toBeNull());
  });
});
