// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { descriptionsOf, focusByKey } from "../../testing.js";
import { Button } from "./button.js";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group.js";
import { TooltipProvider, WithTooltip } from "./tooltip.js";

/** How many of Radix's Tooltip trees are mounted, and how many times they've been drawn. */
const radix = vi.hoisted(() => ({ mounted: 0, drawn: 0 }));
vi.mock("radix-ui", async (original) => {
  const real = await original<typeof import("radix-ui")>();
  const { useLayoutEffect } = await import("react");
  function Root(props: Parameters<typeof real.Tooltip.Root>[0]) {
    radix.drawn += 1;
    useLayoutEffect(() => {
      radix.mounted += 1;
      return () => {
        radix.mounted -= 1;
      };
    }, []);
    return <real.Tooltip.Root {...props} />;
  }
  return { ...real, Tooltip: { ...real.Tooltip, Root } };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const setUp = (ui: ReactNode) => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  render(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>);
  return user;
};
/** Long enough for a tooltip that opens on a focus to have opened. */
const rest = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
const tip = () => screen.queryByRole("tooltip")?.textContent;
/**
 * `ms` go by on the fake clock, for a test of the delay itself: on the real one, a busy computer
 * makes a short wait outlast the delay (#3033). Radix's tree hears of the pointer in a microtask,
 * which runs first. user-event waits on the real clock, so such a test uses `fireEvent`.
 */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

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

  it("is no wider than 252 px, and breaks a path that has no spaces", async () => {
    const user = setUp(<Button tooltip="C:\\Sites\\Bakery.webforge">Bakery</Button>);
    await user.tab();
    await screen.findByRole("tooltip");
    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content?.classList.contains("max-w-72")).toBe(true);
    expect(content?.classList.contains("wrap-anywhere")).toBe(true);
  });
});

describe("a closed tooltip mounts nothing of Radix's (#2505)", () => {
  it("in any of its forms, however often its control is drawn", () => {
    radix.drawn = 0;
    const controls = (
      <TooltipProvider>
        <Button tooltip="Undo (Ctrl+Z)">Undo</Button>
        <WithTooltip tooltip="Why" disableable>
          <button type="button" disabled>
            Off
          </button>
        </WithTooltip>
        <WithTooltip tooltip="Its whole name" whenCut>
          <span>Its whole…</span>
        </WithTooltip>
        <ToggleGroup type="single" aria-label="Device">
          <ToggleGroupItem value="desktop" tooltip="Desktop">
            D
          </ToggleGroupItem>
        </ToggleGroup>
      </TooltipProvider>
    );
    const view = render(controls);
    view.rerender(controls);
    expect(radix).toEqual({ mounted: 0, drawn: 0 });
    expect(document.querySelectorAll("[data-tooltip-trigger]")).toHaveLength(4);
  });

  it("mounts it on Tab, with the same control focused and described, and unmounts it after", async () => {
    const user = setUp(
      <>
        <Button tooltip="Undo (Ctrl+Z)" aria-describedby="more">
          Undo
        </Button>
        <Button>Next</Button>
        <p id="more">Your last change</p>
      </>,
    );
    const undo = screen.getByRole("button", { name: "Undo" });
    await user.tab();
    expect((await screen.findByRole("tooltip")).textContent).toBe("Undo (Ctrl+Z)");
    expect(radix.mounted).toBe(1);
    expect(screen.getByRole("button", { name: "Undo" })).toBe(undo);
    expect(document.activeElement).toBe(undo);
    expect(descriptionsOf(undo)).toEqual(["Your last change", "Undo (Ctrl+Z)"]);
    expect(undo.dataset.state).toBe("instant-open");

    await user.tab();
    await rest();
    expect(tip()).toBeUndefined();
    expect(radix.mounted).toBe(0);
    expect(undo.isConnected).toBe(true);
    expect(descriptionsOf(undo)).toEqual(["Your last change"]);
    expect(undo.dataset.state).toBe("closed");
  });

  it("stays shut for a focus or a pointer gone before Radix's tree is there to hear of either", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Button tooltip="Undo (Ctrl+Z)">Undo</Button>
      </TooltipProvider>,
    );
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => {
      focusByKey(undo);
      undo.blur();
    });
    await rest();
    expect(tip()).toBeUndefined();
    act(() => {
      focusByKey(undo);
      fireEvent.pointerDown(undo);
    });
    await rest();
    expect(tip()).toBeUndefined();
    expect(radix.mounted).toBe(0);
  });

  it("opens on resting the pointer, not on passing over, and stays shut after Escape until it comes back", async () => {
    vi.useFakeTimers();
    render(
      <TooltipProvider delayDuration={100} skipDelayDuration={0}>
        <Button tooltip="Undo (Ctrl+Z)">Undo</Button>
      </TooltipProvider>,
    );
    const undo = screen.getByRole("button", { name: "Undo" });
    fireEvent.pointerMove(undo);
    await pass(20);
    expect(radix.mounted).toBe(1);
    fireEvent.pointerLeave(undo);
    await pass(200);
    expect(tip()).toBeUndefined();
    expect(radix.mounted).toBe(0);

    // Come and gone before Radix's tree is there to hear either.
    act(() => {
      fireEvent.pointerMove(undo);
      fireEvent.pointerLeave(undo);
    });
    await pass(200);
    expect(tip()).toBeUndefined();
    expect(radix.mounted).toBe(0);

    fireEvent.pointerMove(undo);
    await pass(200);
    expect(tip()).toBe("Undo (Ctrl+Z)");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await pass(50);
    expect(radix.mounted).toBe(0);
    // Moving on it still, as a hand does.
    fireEvent.pointerMove(undo);
    await pass(200);
    expect(tip()).toBeUndefined();

    fireEvent.pointerLeave(undo);
    fireEvent.pointerMove(undo);
    await pass(200);
    expect(tip()).toBe("Undo (Ctrl+Z)");
  });

  it("isn't opened by the pointer after a click before its delay is up", async () => {
    vi.useFakeTimers();
    render(
      <TooltipProvider delayDuration={60}>
        <Button tooltip="Undo (Ctrl+Z)">Undo</Button>
      </TooltipProvider>,
    );
    const undo = screen.getByRole("button", { name: "Undo" });
    fireEvent.pointerMove(undo);
    await pass(20);
    expect(radix.mounted).toBe(1);
    fireEvent.pointerDown(undo);
    fireEvent.pointerUp(undo);
    fireEvent.click(undo);
    await pass(150);
    expect(tip()).toBeUndefined();
    expect(radix.mounted).toBe(0);
  });

  it("opens in React's strict mode, which mounts everything twice", async () => {
    const user = setUp(
      <StrictMode>
        <Button tooltip="Undo (Ctrl+Z)">Undo</Button>
      </StrictMode>,
    );
    await user.hover(screen.getByRole("button", { name: "Undo" }));
    await rest();
    expect(tip()).toBe("Undo (Ctrl+Z)");
  });
});
