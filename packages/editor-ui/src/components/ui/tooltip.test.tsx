// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "./button.js";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group.js";
import { TooltipProvider } from "./tooltip.js";

afterEach(cleanup);

const setUp = (ui: ReactNode) => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  render(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>);
  return user;
};
/** Long enough for a tooltip that opens on a focus to have opened. */
const rest = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
const tip = () => screen.queryByRole("tooltip")?.textContent;

describe("a tooltip on focus (#2836)", () => {
  it("doesn't open on a focus a dialog gives back, closed with Escape, and does on Tab", async () => {
    const user = setUp(
      <>
        <Dialog>
          <DialogTrigger asChild>
            <Button tooltip="Publish (Ctrl+U)">Publish</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogTitle>Publish</DialogTitle>
          </DialogContent>
        </Dialog>
        <Button>Next</Button>
      </>,
    );
    const publish = screen.getByRole("button", { name: "Publish" });
    await user.click(publish);
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await rest();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(publish);
    expect(tip()).toBeUndefined();

    await user.tab();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(publish);
    await rest();
    expect(tip()).toBe("Publish (Ctrl+U)");
  });

  it("doesn't open on a focus a menu gives back, closed with Escape after its arrows", async () => {
    const user = setUp(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button tooltip="The page's size">Size</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Phone</DropdownMenuItem>
          <DropdownMenuItem>Tablet</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const size = screen.getByRole("button", { name: "Size" });
    await user.click(size);
    await user.keyboard("{ArrowDown}{ArrowDown}{Escape}");
    await rest();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(size);
    expect(tip()).toBeUndefined();
  });

  it("opens as an arrow key moves along a group, which moves the focus in a timer", async () => {
    const user = setUp(
      <ToggleGroup type="single" defaultValue="desktop" aria-label="Device">
        <ToggleGroupItem value="desktop" tooltip="Desktop (Ctrl+1)">
          D
        </ToggleGroupItem>
        <ToggleGroupItem value="tablet" tooltip="Tablet (Ctrl+2)">
          T
        </ToggleGroupItem>
      </ToggleGroup>,
    );
    await user.tab();
    await rest();
    expect(tip()).toBe("Desktop (Ctrl+1)");
    await user.keyboard("{ArrowRight}");
    await rest();
    expect(tip()).toBe("Tablet (Ctrl+2)");
  });

  it("is no wider than 288 px, and breaks a path that has no spaces", async () => {
    const user = setUp(<Button tooltip="C:\\Sites\\Bakery.webforge">Bakery</Button>);
    await user.tab();
    await screen.findByRole("tooltip");
    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content?.classList.contains("max-w-72")).toBe(true);
    expect(content?.classList.contains("wrap-anywhere")).toBe(true);
  });
});
