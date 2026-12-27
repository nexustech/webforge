// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type EditorLevel, EditorLevelProvider, TooltipProvider } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { AutosaveState } from "../storage/autosave.js";
import { SaveStatus } from "../storage/SaveStatus.js";
import { fakeResizeObservers } from "../testing/resize-observers.test-helper.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { TitleBar } from "./TitleBar.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The search box's least width, and what it holds beside the name. */
const LEAST = 140;
const BESIDE_NAME = 60;

/**
 * Lays the bar out as a browser does, from what's drawn in it: happy-dom lays nothing out. The
 * search box takes the room the rest leaves, down to its least, past which the bar overflows. The
 * name's element is what's cut, never the button round it.
 */
function layOut(bar: { width: number; others: number }) {
  const statusWidth = () => {
    const status = document.querySelector("[data-status]");
    if (status === null) return 0;
    const shown = [...status.querySelectorAll("span")].some(
      (each) => /^(Saved|Saving…|Not saved)$/.test(each.textContent) && !each.closest(".sr-only"),
    );
    if (!shown) return 24.5;
    return status.getAttribute("data-status") === "error" ? 86 : 60;
  };
  const countWidth = () => {
    const button = document.querySelector(`[data-command="${COMMAND_IDS.siteCheck}"]`);
    if (button === null) return 0;
    // The tips are folded by the container query too, below 1040 px.
    return button.textContent.includes("tips") && bar.width >= 1040 ? 130 : 80;
  };
  const nameWidth = () =>
    10 * (document.querySelector("[data-slot='title-bar'] .truncate")?.textContent.length ?? 0);
  const search = () => Math.max(LEAST, bar.width - bar.others - statusWidth() - countWidth());
  const widthOf = (element: Element): number => {
    if (element.matches("header")) return bar.width;
    if (element.matches("[data-command]")) return countWidth();
    if (element.firstElementChild?.matches("[data-status]")) return statusWidth();
    if (element.querySelector("[aria-haspopup='dialog'] .truncate") !== null) return search();
    if (element.matches("[aria-haspopup='dialog']")) return search();
    return 0;
  };
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const last = this.parentElement?.matches("header") && this.nextElementSibling === null;
    const right = last ? bar.others + statusWidth() + countWidth() + search() : widthOf(this);
    return { width: widthOf(this), left: 0, right } as DOMRect;
  });
  const isName = (element: Element) => element.matches("[data-slot='title-bar'] .truncate");
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return isName(this) ? search() - BESIDE_NAME : widthOf(this);
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return isName(this) ? Math.max(nameWidth(), search() - BESIDE_NAME) : widthOf(this);
  });
}

/** The bar with a save status and Site Check's count, laid out `width` px wide. */
function drawBar(width: number, siteName = "Bloom Bakery", level: EditorLevel = "simple") {
  const bar = { width, others: 600 };
  layOut(bar);
  const observers = fakeResizeObservers();
  const registry = createCommandRegistry();
  registry.register({
    id: COMMAND_IDS.siteCheck,
    label: "Site Check",
    status: "5 to fix · 13 tips",
    shortStatus: "5 to fix",
    run: vi.fn(),
  });
  const store = createStore<AutosaveState>()(() => ({ status: "saved" }));
  const tree = (name: string) => (
    <CommandRegistryProvider registry={registry}>
      <TooltipProvider>
        <EditorLevelProvider level={level}>
          <TitleBar siteName={name} saveStatus={(fit) => <SaveStatus status={store} {...fit} />} />
        </EditorLevelProvider>
      </TooltipProvider>
    </CommandRegistryProvider>
  );
  const { rerender } = render(tree(siteName));
  const header = screen.getByRole("banner");
  return {
    store,
    registry,
    rename: (name: string) => rerender(tree(name)),
    /** Measured again with nothing changed. */
    again: () => observers.resize(header),
    resize: (next: number) => {
      bar.width = next;
      observers.resize(header);
    },
    /** Another control comes or goes: the group it's in is resized, not the bar. */
    others: (next: number) => {
      bar.others = next;
      const group = header.querySelector("[data-status]")?.parentElement?.parentElement;
      observers.resize(group as Element);
    },
  };
}

/** What's folded: the save status in words or as its mark, and the count with its tips or short. */
function shown(): string {
  const status = document.querySelector("[data-status]");
  const words = status?.querySelector("p, button");
  const count = document.querySelector(`[data-command="${COMMAND_IDS.siteCheck}"]`);
  const inWords = words?.querySelector(".sr-only") === null ? "words" : "mark";
  return `${inWords}, ${count?.textContent.includes("tips") ? "tips" : "short"}`;
}

// The name needs 120 px + 60: the bar needs 600 + 180 + 60 + 130 = 970 for "Saved" in words and the
// tips, 996 for "Not saved", and 934.5 with the mark. The tips show from 1040 px only, so `others`
// is larger where they matter.
describe("the title bar's measured words (#2514, #2515)", () => {
  it.each(["saved", "saving", "error"] as const)(
    "shows %s in words with room for the site's whole name, and as its mark without",
    (status) => {
      const bar = drawBar(1300);
      act(() => bar.store.setState({ status }));
      expect(shown()).toBe("words, tips");
      bar.resize(880);
      expect(shown()).toMatch(/^mark/);
      bar.resize(1300);
      expect(shown()).toBe("words, tips");
    },
  );

  it("folds the status first, then the tips", () => {
    const bar = drawBar(1300);
    bar.others(940);
    expect(shown()).toBe("mark, tips");
    bar.others(1000);
    expect(shown()).toBe("mark, short");
  });

  it("fits a failed save in the render that shows it, before any resize is told of", () => {
    const bar = drawBar(1300);
    bar.others(920);
    // 10 px to spare with "Saved", 16 short with "Not saved".
    expect(shown()).toBe("words, tips");
    act(() => bar.store.setState({ status: "error", failure: "unknown" }));
    expect(shown()).toBe("mark, tips");
    act(() => bar.store.setState({ status: "saved" }));
    expect(shown()).toBe("words, tips");
  });

  it("follows a rename both ways", () => {
    const bar = drawBar(1300);
    bar.others(920);
    expect(shown()).toBe("words, tips");
    bar.rename("Bloom Bakery and Café");
    expect(shown()).toBe("mark, short");
    bar.rename("Bloom Bakery");
    expect(shown()).toBe("words, tips");
  });

  it("brings the words back as another control goes: the bar's own width doesn't change (an AI app)", () => {
    const bar = drawBar(1300);
    bar.others(950);
    expect(shown()).toBe("mark, tips");
    bar.others(920);
    expect(shown()).toBe("words, tips");
  });

  it.each([1300, 1200, 1100, 1045, 1035, 900, 880, 860, 700])(
    "comes to the same at %i px from a wider bar and from a narrower one, and stays",
    (width) => {
      const results = [1700, 500].map((from) => {
        const bar = drawBar(from);
        bar.resize(width);
        const first = shown();
        for (let times = 0; times < 4; times++) {
          bar.again();
          expect(shown()).toBe(first);
        }
        cleanup();
        return first;
      });
      expect(results[0]).toBe(results[1]);
    },
  );

  it("never runs past its room for the words, by a pixel's leeway either (#2475)", () => {
    // The name needs less than the search box's least, which its class gives it in the app: past
    // that, the bar itself overflows.
    const least = document.createElement("style");
    least.textContent = `[data-slot='title-bar'] [aria-haspopup='dialog'] { min-width: ${LEAST}px }`;
    document.head.append(least);
    const bar = drawBar(1300, "Rosa's");
    for (let others = 940; others <= 975; others += 0.5) {
      bar.others(others);
      const end = screen.getByRole("banner").lastElementChild?.getBoundingClientRect().right;
      expect(end, `${others} px of others, ${shown()}`).toBeLessThanOrEqual(1300);
    }
    expect(shown()).toBe("mark, tips");
    least.remove();
  });

  it("doesn't flick at the edge, where a pixel's leeway keeps what's drawn", () => {
    const bar = drawBar(1300);
    for (const others of [929, 930, 931, 932, 931, 930, 929]) {
      bar.others(others);
      const first = shown();
      bar.again();
      bar.again();
      expect(shown()).toBe(first);
    }
  });

  it("measures only what's there: the start screen has no save status or count", () => {
    layOut({ width: 700, others: 300 });
    fakeResizeObservers();
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.newSite, label: "New Site…", run: vi.fn() });
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <TitleBar siteName="Webforge" />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );
    const banner = screen.getByRole("banner");
    expect(banner.querySelector("[data-status]")).toBeNull();
    // Nor the line that sets Undo and Redo apart.
    expect(banner.querySelector(".w-px")).toBeNull();
  });
});
