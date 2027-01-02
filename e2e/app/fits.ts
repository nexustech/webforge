import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { OPEN_WAIT, timeForRun } from "./budget.js";
import { editor } from "./editor.js";
import { settled } from "./settled.js";

// Whether a dialog or panel fits the window (product owner, 26 Nov 2026; CLAUDE.md, "Every dialog
// and panel fits the window"): inside it and below the title bar, never scrolling sideways, never
// scrolling itself as well as something inside it, its top still as its content changes, and at
// most one scroll area under the pointer anywhere in it. dialog-fit's rounds hold every dialog
// and panel to these (#1433); the styling dialogs' spec adds their own (#1440, H3).

/**
 * Sizes the editor's window to `width` × `height` px, at `zoom` times the interface's text
 * (Settings' text size, 125% as 1.25), and waits until the page is that size: the window
 * unmaximized, and allowed smaller than the least it keeps for the size of its text (#1195).
 * The zoom first, then the size: zooming grows the window's least size, and may grow the window.
 * Returns the page's width and height in CSS px.
 *
 * The zoom is set as a person sets it, with View's keys, through the editor's own preferences, so
 * the editor draws what that zoom shows, Reset Interface Zoom in View included (#2256). For the
 * editor's window, with no menu or dialog open while the zoom changes: no command runs then.
 *
 * A window its screen can't hold at that size fails saying so, with the screen's work area, rather
 * than as a pixel or two short (#2274).
 */
export async function sizeWindow(
  app: ElectronApplication,
  page: Page,
  { width, height, zoom = 1 }: { width: number; height: number; zoom?: number },
): Promise<{ width: number; height: number }> {
  await zoomInterface(page, zoom);
  const css = { width: Math.floor(width / zoom), height: Math.floor(height / zoom) };
  // The page's own window: a site with its own components has a hidden one too, which can be the
  // app's first (#2853).
  const main = await app.browserWindow(page);
  // Why the window is short, when its screen holds it so: as last read.
  let held: string | undefined;
  try {
    await expect(async () => {
      held = undefined;
      await main.evaluate(
        (window, size) => {
          window.unmaximize();
          window.setMinimumSize(600, 400);
          window.setContentSize(size.width, size.height);
        },
        { width, height },
      );
      const inner = await page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      // Read once the page has its size: a window manager resizes the window after the call.
      const placed = await app.evaluate(({ screen }, window) => {
        const [contentWidth = 0, contentHeight = 0] = window.getContentSize();
        // On Windows the outer bounds can include the window's invisible resize borders, which
        // makes the frame `heldShort` works out a few px larger than it shows.
        const bounds = window.getBounds();
        return {
          content: { width: contentWidth, height: contentHeight },
          bounds,
          workArea: screen.getDisplayMatching(bounds).workArea,
        };
      }, main);
      held = heldShort({ width, height }, placed.content, placed.bounds, placed.workArea);
      expect(Math.abs(inner.width - css.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(inner.height - css.height)).toBeLessThanOrEqual(1);
    }).toPass({ timeout: timeForRun(OPEN_WAIT) });
  } catch (error) {
    if (held !== undefined) throw new Error(held, { cause: error });
    throw error;
  }
  return page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
}

/** A size in px. */
type Size = { readonly width: number; readonly height: number };

/** A rectangle on the screen in px: a window's outer bounds, or a screen's work area. */
type Rect = Size & { readonly x: number; readonly y: number };

/**
 * Why a window whose content was asked to be `asked` is `got`, when its screen holds it short: its
 * frame (its outer `bounds` less its content) and the size asked for together are more than the
 * screen's `workArea`, in the direction it's short. Undefined when it isn't short by more than a
 * pixel, or would fit its screen, whatever made it short then (#2274). Only the window's size is
 * compared, not where it is: a window that fits can be moved to fit.
 */
export function heldShort(
  asked: Size,
  got: Size,
  bounds: Rect,
  workArea: Rect,
): string | undefined {
  const reasons: string[] = [];
  for (const [side, word] of [
    ["width", "wide"],
    ["height", "high"],
  ] as const) {
    const frame = bounds[side] - got[side];
    if (got[side] < asked[side] - 1 && asked[side] + frame > workArea[side]) {
      reasons.push(
        `can't be ${asked[side]} px ${word}: with its frame's ${frame} px it would be ${asked[side] + frame}, and it's ${got[side]}`,
      );
    }
  }
  if (reasons.length === 0) return undefined;
  return `The screen's work area is ${workArea.width} × ${workArea.height} px, so the window ${reasons.join("; and ")}. Ask for a size that fits the screen, or run on a larger one.`;
}

/** The interface's zoom, as main holds it (Settings' text size, 1.25 for 125%). */
const interfaceZoomOf = (page: Page): Promise<number> =>
  page.evaluate(
    async () =>
      (
        await (
          window as unknown as {
            webforge: { prefs: { get(): Promise<{ interfaceZoom: number }> } };
          }
        ).webforge.prefs.get()
      ).interfaceZoom,
  );

/**
 * Zooms the interface to `zoom` with View's Zoom In and Zoom Out Interface keys, one step at a time,
 * each step waited for in main and then in the page's own scale, so the window is at its zoom
 * before anything is sized (#2256). A step that doesn't land fails at once, and isn't pressed
 * again: the app takes every press, quick ones included, unless a menu or dialog is open. One is
 * pressed only in a quiet window, and a window that isn't fails naming what's in the way (#2274).
 */
async function zoomInterface(page: Page, zoom: number): Promise<void> {
  let now = await interfaceZoomOf(page);
  while (now !== zoom) {
    const inTheWay = await keepingKeysFrom(page);
    if (inTheWay.length > 0) {
      throw new Error(
        `Zoom ${zoom} is pressed with View's keys, which do nothing with ${inTheWay.join(" and ")}: close it, or move the focus out of it, first`,
      );
    }
    const direction = zoom > now ? "in" : "out";
    const before = { zoom: now, scale: await page.evaluate(() => window.devicePixelRatio) };
    await page.keyboard.press(
      direction === "in" ? "ControlOrMeta+Alt+Equal" : "ControlOrMeta+Alt+Minus",
    );
    await expect
      .poll(() => interfaceZoomOf(page), {
        message: `Zoom ${direction === "in" ? "In" : "Out"} Interface from ${before.zoom}: no step. Is a menu or dialog open (no command runs then), or the zoom at its last level?`,
      })
      .not.toBe(before.zoom);
    now = await interfaceZoomOf(page);
    if (direction === "in" ? now > zoom : now < zoom) {
      throw new Error(
        `Zoom ${zoom} isn't one of the interface's levels: it went from ${before.zoom} to ${now}`,
      );
    }
    // Main has applied it once the page's scale has changed by the step.
    const scale = (before.scale * now) / before.zoom;
    await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBeCloseTo(scale, 2);
  }
}

/**
 * What would keep View's keys from working in `page` (#2274), by the app's own rule
 * (`isInDialog` in the renderer's `shell/commands.ts`): a modal dialog, an alert dialog or a menu
 * open, not one closing, or the focus inside any dialog or menu. The focus in the canvas's frame
 * doesn't stop them: the app installs its command keys in the frame's window too. `dialog-fit`'s
 * `overlays` differs on purpose: it closes whatever shows, modal or not.
 */
function keepingKeysFrom(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const named = (element: Element) => {
      const labelledBy = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/);
      const label =
        element.getAttribute("aria-label") ??
        labelledBy.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
      return `the ${element.getAttribute("role")} "${label.trim()}"`;
    };
    const open = [
      '[role="dialog"][aria-modal="true"]',
      '[role="alertdialog"]',
      '[role="menu"]',
    ].map((selector) => `${selector}:not([data-state="closed"])`);
    const found = [...document.querySelectorAll(open.join(", "))].map(
      (element) => `${named(element)} open`,
    );
    const focused = document.activeElement;
    const holding = focused?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]');
    if (holding != null && !found.includes(`${named(holding)} open`)) {
      found.push(`the focus in ${named(holding)}`);
    }
    return found;
  });
}

/**
 * Waits until the window has folded its side columns, or not, for the size it was just given: it
 * does as it's resized, and has two frames on. What's opened before then can press a tab that is
 * about to go: 6 of 20 starts at 960 px did (24 Dec 2026, #2657).
 */
export async function columnsFolded(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve)));
      }),
  );
}

/**
 * Opens the left column again where the window folded it to its strip (#1742): a window narrower
 * than 1100 px with both side columns open folds the left, whatever the layout. A spec that uses
 * the left column, or measures the editor with both open, calls this once it has sized the window,
 * and gets both open as a person has them who drags the left open: to the default 300 px, or as
 * far as the canvas's least lets it. The window keeps a column the person opens. Does nothing
 * where the window hasn't folded it.
 */
export async function openBothColumns(page: Page): Promise<void> {
  // Frames, not a wait for the strip: a narrow window doesn't always fold. One the left was opened
  // in stays as it is made narrower still, so the strip can't be waited for without knowing how
  // the window got here.
  await columnsFolded(page);
  const strip = editor(page).leftStrip;
  if (!(await strip.isVisible())) return;
  const edge = page.getByRole("separator", { name: "Resize the left panels", exact: true });
  const box = await edge.boundingBox();
  if (box === null) throw new Error("The left column's edge isn't on the page.");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // From the strip's 36 px to the default 300 px: a first move of 2 px, inside the edge's grab
  // area, then 4 px at a time. The edge holds the pointer from the press, so a first move onto the
  // canvas's iframe keeps the drag now (#1918, tested in layout.spec.ts); a person's drag needs no
  // small first step. This helper keeps its own all the same.
  await page.mouse.move(x + 2, y);
  await page.mouse.move(x + 264, y, { steps: 66 });
  await page.mouse.up();
  await expect(editor(page).left).toBeVisible();
  await expect(editor(page).right).toBeVisible();
}

/**
 * The scroll areas under the pointer at the middle of `target`, scrolled into view first, from the
 * innermost out: each element between it and the page that can scroll (its overflow lets it, and
 * what it holds is longer than it shows), named by its label or classes.
 */
async function scrollAreasUnder(target: Locator): Promise<string[]> {
  await target.scrollIntoViewIfNeeded();
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const areas: string[] = [];
    for (let each = hit; each !== null; each = each.parentElement) {
      const style = getComputedStyle(each);
      const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";
      if (
        (scrolls(style.overflowY) && each.scrollHeight > each.clientHeight + 1) ||
        (scrolls(style.overflowX) && each.scrollWidth > each.clientWidth + 1)
      ) {
        areas.push(each.getAttribute("aria-label") ?? each.className.toString().slice(0, 60));
      }
    }
    return areas;
  });
}

/**
 * The rules a dialog or panel is held to (#1433), numbered as the issue numbers them:
 * - 2: inside the window, its top below the title bar (or the window controls' area);
 * - 3: nothing in it scrolls sideways;
 * - 4: when something inside it scrolls, it doesn't scroll itself as well;
 * - 5: its top stays put through a change of state ({@link movedFaults});
 * - 6: the title bar fits ({@link titleBarFaults});
 * - 7: the keyboard can leave either end of a dialog: Shift+Tab from its first control, and Tab
 *   from its last, move the focus to another inside it, never back to the same (#1650, WCAG
 *   2.1.2);
 * - 8: Tab goes round a dialog, from its first control back to it, at a person's pace (its tooltips
 *   opening), never landing on the dialog itself or leaving it (#1672, WCAG 2.1.2);
 * - 9: a select's choice cut short shows whole in its tooltip (`cutSelects`, #2050; UI rules §1).
 */
export type FitRule = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/** A rule broken, with what was measured, so a failure says what it saw (anti-pattern 20). */
export type FitFault = {
  readonly rule: FitRule;
  readonly says: string;
  /** The change of state it showed after, by name; none for what showed once it opened. */
  readonly change?: string;
};

/** What {@link fitOf} measures of a dialog or panel, in CSS px. */
export type Fit = {
  readonly top: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  /** Where the title bar ends: the bar the page draws, or the window controls' area if lower. */
  readonly titleBar: number;
  /** Where the bar the page draws ends: 0 when none was found, which rule 2 reports. */
  readonly bar: number;
  readonly window: { readonly width: number; readonly height: number };
  /**
   * The window's size to a hundredth of a px (`visualViewport`), which `window` rounds to whole px:
   * at a display scaling that's 652.8 where `window` says 653 (#2639).
   */
  readonly exact?: { readonly width: number; readonly height: number };
  /** What scrolls sideways in it, itself included: label or classes, and by how much. */
  readonly sideways: readonly string[];
  /** How far it scrolls itself, top to bottom: 0 when it doesn't. */
  readonly ownScroll: number;
  /** What inside it scrolls up and down, by label or classes. */
  readonly innerScrolls: readonly string[];
};

/** One reading of {@link Fit}, in the page. */
function readFit(target: Locator): Promise<Fit> {
  return target.evaluate((element) => {
    const overlay = (
      navigator as Navigator & {
        windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect };
      }
    ).windowControlsOverlay;
    const controls = overlay?.visible === true ? overlay.getTitlebarAreaRect().bottom : 0;
    const bar =
      document.querySelector('[data-slot="title-bar"]')?.getBoundingClientRect().bottom ?? 0;
    const box = element.getBoundingClientRect();
    const name = (each: Element) =>
      each.getAttribute("aria-label") ?? (each.className.toString().slice(0, 60) || each.tagName);
    const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";
    const sideways: string[] = [];
    const innerScrolls: string[] = [];
    for (const each of [element, ...element.querySelectorAll("*")]) {
      const style = getComputedStyle(each);
      if (scrolls(style.overflowX) && each.scrollWidth > each.clientWidth + 1) {
        sideways.push(`${name(each)} (${each.scrollWidth} in ${each.clientWidth})`);
      }
      if (
        each !== element &&
        scrolls(style.overflowY) &&
        each.scrollHeight > each.clientHeight + 1
      ) {
        innerScrolls.push(name(each));
      }
    }
    const own = getComputedStyle(element);
    return {
      top: Math.round(box.top * 10) / 10,
      left: Math.round(box.left * 10) / 10,
      right: Math.round(box.right * 10) / 10,
      bottom: Math.round(box.bottom * 10) / 10,
      titleBar: Math.round(Math.max(bar, controls) * 10) / 10,
      bar: Math.round(bar * 10) / 10,
      window: { width: window.innerWidth, height: window.innerHeight },
      exact: {
        width: Math.round((window.visualViewport?.width ?? window.innerWidth) * 100) / 100,
        height: Math.round((window.visualViewport?.height ?? window.innerHeight) * 100) / 100,
      },
      sideways,
      ownScroll: scrolls(own.overflowY)
        ? Math.max(0, element.scrollHeight - element.clientHeight)
        : 0,
      innerScrolls,
    };
  });
}

/** How long apart two readings of a {@link Fit} are. */
const READ_MS = 100;

/** How long a fit may take to read the same twice, on CI; longer on a slower machine (#1839). */
const STEADY_MS = 5_000;

/** `side`'s column, its edge and its width now. */
function column(page: Page, side: "left" | "right") {
  const region = editor(page)[side];
  return {
    edge: page.getByRole("separator", { name: `Resize the ${side} panels`, exact: true }),
    width: async () => (await region.boundingBox())?.width ?? 0,
  };
}

/**
 * Narrows `side`'s column to its 200 px minimum (ShellLayout's `SIDE_MIN_PX`) with its edge's
 * arrow key, as a keyboard can, and gives the width it had before (#1719, #2729), for
 * {@link widenColumn} to put back. Stops at the minimum: an edge dragged past it folds the column
 * to its strip, and the arrow key never does.
 */
export async function narrowestColumn(page: Page, side: "left" | "right"): Promise<number> {
  const { edge, width } = column(page, side);
  const before = await width();
  await edge.focus();
  const narrower = side === "left" ? "ArrowLeft" : "ArrowRight";
  for (let step = 0; step < 40 && (await width()) > 201; step++) {
    await page.keyboard.press(narrower);
  }
  const reached = await width();
  expect(reached, `the ${side} column at its 200 px minimum`).toBeLessThanOrEqual(201);
  // Not its 36 px strip.
  expect(reached, `the ${side} column open, not folded`).toBeGreaterThan(150);
  return before;
}

/**
 * Widens `side`'s column with its edge's arrow key until it's `wide` px or as wide as it goes (its
 * 360 px maximum, or the canvas's least): the layout a case found, put back for the cases after it
 * ({@link narrowestColumn} gives the width it had). A press past the maximum does nothing.
 */
export async function widenColumn(page: Page, side: "left" | "right", wide: number): Promise<void> {
  const { edge, width } = column(page, side);
  await edge.focus();
  const wider = side === "left" ? "ArrowRight" : "ArrowLeft";
  for (let step = 0; step < 40 && (await width()) < wide - 1; step++) {
    await page.keyboard.press(wider);
  }
}

/**
 * The fields of two readings of a {@link Fit} that differ, each as `field: before → after`, for a
 * log line or a failure to say what changed (anti-pattern 20, #1839). Empty when they're the same.
 */
export function fitChanges(before: Fit, after: Fit): string[] {
  return (Object.keys(after) as (keyof Fit)[])
    .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
    .map((field) => `${field}: ${JSON.stringify(before[field])} → ${JSON.stringify(after[field])}`);
}

/**
 * The first {@link Fit} that `read` gives twice in a row, {@link READ_MS} apart. Logs each change
 * meanwhile, and fails after `limitMs` naming the fields that still changed, so a failure says
 * what moved rather than only that something did (#1839).
 */
export async function steadyFit(read: () => Promise<Fit>, limitMs: number): Promise<Fit> {
  const start = Date.now();
  let last = await read();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, READ_MS));
    const next = await read();
    const changes = fitChanges(last, next);
    if (changes.length === 0) return next;
    const after = Date.now() - start;
    console.log(`[fit] changed ${after} ms after its box settled: ${changes.join("; ")}`);
    if (after > limitMs) {
      throw new Error(
        `The dialog or panel didn't keep still in ${limitMs} ms: ${changes.join("; ")}`,
      );
    }
    last = next;
  }
}

/**
 * `target`'s {@link Fit} once the page has settled (anti-pattern 19). First its box, with
 * {@link settled}: the same across two looks, no animation on it or around it. Then the whole
 * reading, the same twice ({@link steadyFit}). The second wait stays apart from `settled`
 * because a fit is more than the box: a list still filling in, a scroll bar coming, or a window
 * controls' overlay reporting late all change it with the box still. Both wait for longer on a
 * slower machine ({@link timeForRun}).
 */
export async function fitOf(target: Locator): Promise<Fit> {
  // Read, not pressed: no point of it need be its own.
  await settled(target, "the measured box", { at: false });
  return steadyFit(() => readFit(target), timeForRun(STEADY_MS));
}

/**
 * How far past an edge rule 2 lets a box go when measured against the window's exact size: under
 * the 0.32 px that Floating UI's rounding to whole screen pixels can move a menu at 150% and 156%
 * (#2552), and over the 0.05 px a box's tenths and the size's hundredths can be out by (#2639).
 */
const EXACT_ROOM = 0.25;

/**
 * The faults `fit` shows against rules 2–4, those of `rules` that are checked. `overlap` is how far
 * it may reach over the title bar: a menu hangs from its title there. With `exact`, rule 2 measures
 * it against the window's exact size, allowing {@link EXACT_ROOM}: the rounds at a display scaling,
 * where a screen pixel is under 1 px (#2639). Without, against its whole px, allowing half of one.
 */
export function fitFaults(
  fit: Fit,
  rules: readonly FitRule[],
  overlap = 0,
  exact = false,
): FitFault[] {
  const faults: FitFault[] = [];
  const { top, left, right, bottom, titleBar } = fit;
  const window = (exact ? fit.exact : undefined) ?? fit.window;
  const room = exact ? EXACT_ROOM : 0.5;
  // No title bar found, as when its data-slot is renamed: nothing to measure the top against, which
  // would pass every dialog where the window controls take no room (Linux, macOS).
  if (rules.includes(2) && fit.bar === 0) {
    faults.push({ rule: 2, says: 'no title bar measured: no [data-slot="title-bar"] drawn' });
  }
  // Asked for and not measured, rule 2 would measure whole px again with nothing to show it.
  if (rules.includes(2) && exact && fit.exact === undefined) {
    faults.push({ rule: 2, says: "no exact window size measured" });
  }
  // Half a pixel for the interface zoom's rounding (#1195), or EXACT_ROOM.
  if (
    rules.includes(2) &&
    (top < titleBar - overlap - room ||
      left < -room ||
      right > window.width + room ||
      bottom > window.height + room)
  ) {
    faults.push({
      rule: 2,
      says: `box ${left},${top} to ${right},${bottom} in a ${window.width} × ${window.height} window, the title bar ending at ${titleBar}`,
    });
  }
  if (rules.includes(3) && fit.sideways.length > 0) {
    faults.push({ rule: 3, says: `scrolls sideways: ${fit.sideways.join(", ")}` });
  }
  if (rules.includes(4) && fit.ownScroll > 1 && fit.innerScrolls.length > 0) {
    faults.push({
      rule: 4,
      says: `scrolls ${fit.ownScroll} px itself while ${fit.innerScrolls.join(", ")} scrolls inside it`,
    });
  }
  return faults;
}

/** The fault, if any, of a top edge that moved from `before` to `after` as `change` happened. */
export function movedFaults(before: Fit, after: Fit, change: string): FitFault[] {
  return Math.abs(after.top - before.top) > 1
    ? [{ rule: 5, says: `${change}: its top moved from ${before.top} to ${after.top}` }]
    : [];
}

/**
 * The least the title bar's first row has to spare, in CSS px, with every optional control on, at the
 * least room there is (`LEAST_ROOM`, dialog-fit/round.ts; UR-16). It has one form at every width, so
 * this is all the room a new control could take: when one doesn't fit, it replaces a control or goes
 * in a menu. Never lower the floor. The exception, 150% text on a small laptop (#3080), where the
 * row does give way, isn't held to it.
 */
export const LEAST_SPARE = 20;

/**
 * The title bar's layout, both rows, with Site Check showing `count` and named by `whole`, its tips
 * too (#1166), once the canvas toolbar has fitted itself. They're given
 * to its command, as a check that finds them does, so the app draws them.
 *
 * It says whether any two of its controls are over each other or anything is cut off, where the
 * controls end against the window's own buttons on the right (Windows, Linux) and start against
 * them on the left (macOS's traffic lights, #1549), and how wide the search box is, which takes
 * what's left (#1166): `spare` over its least. `step` is how much the first row has given up, 0 at
 * every size but 150% text on a small laptop (#3080), and `siteCheck` what Site Check's button
 * says. Only the second row isn't beside the window's own
 * buttons. `tools` names the canvas toolbar's controls that show, in order. `area` says whether the
 * window controls' area was measured at all. It throws when it can't have the counts shown. The start
 * screen's bar has no Site Check: it's measured as it is, given no `count`.
 */
export function titleBarLayout(page: Page, count?: string, whole = count) {
  return page.getByRole("banner").evaluate(
    async (header, shown) => {
      // The bar fits itself a frame or two after a change, and to a window just resized.
      const settled = () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, 250);
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
        });
      const showCounts = async (count: string, whole: string) => {
        const check = [...header.querySelectorAll("button")].find((button) =>
          (button.getAttribute("aria-label") ?? "").startsWith("Site Check:"),
        );
        if (check === undefined) throw new Error("the title bar has no Site Check button");
        // The window's commands, which React has at the element that provides them.
        type Registry = { update(id: string, changes: Record<string, string | undefined>): void };
        type Fiber = { return?: Fiber; memoizedProps?: { registry?: Registry } };
        const key = Object.keys(header).find((each) => each.startsWith("__reactFiber$")) ?? "";
        let fiber = (header as unknown as Record<string, Fiber | undefined>)[key];
        while (fiber !== undefined && fiber !== null && !fiber.memoizedProps?.registry?.update) {
          fiber = fiber.return;
        }
        const registry = fiber?.memoizedProps?.registry;
        if (registry === undefined) throw new Error("React no longer says what the commands are");
        // Again if a check of the site's own put its count back meanwhile, but not for ever.
        const isShown = () => check.getAttribute("aria-label")?.includes(`: ${whole}`) === true;
        for (let tries = 0; tries === 0 || !isShown(); tries += 1) {
          if (tries === 5) throw new Error(`Site Check's button never showed “${whole}”`);
          registry.update(check.dataset.command ?? "", {
            status: whole,
            shortStatus: count,
            // As Site Check gives it: the number there is to fix, and nothing for the rest (#3080).
            leastStatus: /^(\d+) to fix$/.exec(count)?.[1],
          });
          await settled();
        }
      };
      if (shown.count === undefined || shown.whole === undefined) await settled();
      else await showCounts(shown.count, shown.whole);
      const overlay = (
        navigator as Navigator & {
          windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect };
        }
      ).windowControlsOverlay;
      // The page's room between the window's own buttons: after macOS's traffic lights on the left
      // (#1549), before Windows' and Linux's buttons on the right.
      const area = overlay?.visible === true ? overlay.getTitlebarAreaRect() : undefined;
      const room = area?.right ?? document.documentElement.clientWidth;
      const start = area?.left ?? 0;
      // Each control: a button, a menu's title or a choice, not one holding another.
      const controls = [
        ...header.querySelectorAll<HTMLElement>(
          "button, select, [role='menuitem'], [role='radio']",
        ),
      ]
        .filter((each) => each.getBoundingClientRect().width > 0)
        .filter((each) => each.querySelector("button, [role='menuitem'], [role='radio']") === null);
      const rowOf = (each: HTMLElement) => each.closest('[data-slot="tool-row"]');
      // All but the second row's: one added outside both rows is held to the window's buttons too.
      const inBar = controls.filter((each) => rowOf(each) === null);
      const nameOf = (each: HTMLElement) =>
        each.getAttribute("aria-label") ??
        (each instanceof HTMLSelectElement ? each.labels[0]?.textContent : each.textContent) ??
        "";
      const overlaps: string[] = [];
      controls.forEach((a, index) => {
        for (const b of controls.slice(index + 1)) {
          const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
          if (
            ra.left < rb.right - 0.5 &&
            rb.left < ra.right - 0.5 &&
            // In one row, side by side: one put on a line of its own below another is a fault too.
            (rowOf(a) === rowOf(b) || (ra.top < rb.bottom - 0.5 && rb.top < ra.bottom - 0.5))
          ) {
            overlaps.push(`${nameOf(a)} × ${nameOf(b)}`);
          }
        }
      });
      const publish = controls.find((each) => each.textContent === "Publish");
      // By its name: other title bar buttons open dialogs too, a failed save's "Not saved" before it
      // (#2447).
      const searchBox = [...header.querySelectorAll("button")].find((button) =>
        (button.textContent ?? "").startsWith("Search commands"),
      );
      // How much the first row has given up for want of room (#3080): 1, Site Check's words; 2, the
      // search box's shortcut too.
      const words = controls.find((each) =>
        each.getAttribute("aria-label")?.startsWith("Site Check:"),
      )?.textContent;
      const step =
        searchBox?.querySelector("kbd") === null
          ? 2
          : words !== undefined && /^\d*$/.test(words)
            ? 1
            : 0;
      // The control that reaches furthest right, against the window controls' area.
      const furthest = inBar.reduce<HTMLElement | undefined>(
        (far, each) =>
          far === undefined ||
          each.getBoundingClientRect().right > far.getBoundingClientRect().right
            ? each
            : far,
        undefined,
      );
      // And the control that starts furthest left, against the area's left edge.
      const leftmost = inBar.reduce<HTMLElement | undefined>(
        (near, each) =>
          near === undefined ||
          each.getBoundingClientRect().left < near.getBoundingClientRect().left
            ? each
            : near,
        undefined,
      );
      return {
        searchWidth: searchBox?.getBoundingClientRect().width ?? 0,
        // What the search box has over its least, 140 px: all the first row has to give.
        spare: (searchBox?.getBoundingClientRect().width ?? 0) - 140,
        step,
        siteCheck: words ?? "",
        area: area !== undefined,
        room,
        start,
        furthestLeft: leftmost?.getBoundingClientRect().left ?? Number.POSITIVE_INFINITY,
        leftmost: leftmost?.getAttribute("aria-label") ?? leftmost?.textContent ?? "",
        publishRight: publish?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY,
        furthestRight: furthest?.getBoundingClientRect().right ?? 0,
        furthest: furthest?.getAttribute("aria-label") ?? furthest?.textContent ?? "",
        overlaps,
        // What's wider than its place: a row, or the canvas toolbar, which hides what's past its end.
        cut: [header, ...header.querySelectorAll('[data-slot="tool-row"], [role="toolbar"]')]
          .filter((each) => each.scrollWidth > each.clientWidth + 1)
          .map(
            (each) =>
              `${each.getAttribute("aria-label") ?? "the bar"}: ${each.scrollWidth} in ${each.clientWidth}`,
          ),
        tools: controls.filter((each) => each.closest('[role="toolbar"]') !== null).map(nameOf),
      };
    },
    { count, whole },
  );
}

/** The title bar's layout, as {@link titleBarLayout} reads it. */
export type TitleBarLayout = Awaited<ReturnType<typeof titleBarLayout>>;

/**
 * The faults of rule 6 in `layout`: controls over each other, a row wider than its room, or a
 * control reaching into the window controls' area, on the right or, under macOS's traffic lights,
 * on the left (#1549). On macOS, whose buttons are always drawn over the page, an area not measured
 * is a fault too, as the left edge would check nothing. Half a pixel for the zoom's rounding
 * (#1195).
 */
export function titleBarFaults(
  layout: TitleBarLayout,
  platform: NodeJS.Platform = process.platform,
): FitFault[] {
  const faults: FitFault[] = [];
  if (platform === "darwin" && !layout.area) {
    faults.push({
      rule: 6,
      says: "no window controls' area measured, so nothing checks the traffic lights",
    });
  }
  if (layout.overlaps.length > 0) {
    faults.push({ rule: 6, says: `controls over each other: ${layout.overlaps.join(", ")}` });
  }
  if (layout.cut.length > 0) {
    faults.push({ rule: 6, says: `wider than its room: ${layout.cut.join(", ")}` });
  }
  if (layout.furthestLeft < layout.start - 0.5) {
    faults.push({
      rule: 6,
      says: `${layout.leftmost} starts at ${layout.furthestLeft}, left of the window controls' area at ${layout.start}`,
    });
  }
  if (layout.furthestRight > layout.room + 0.5) {
    faults.push({
      rule: 6,
      says: `${layout.furthest} ends at ${layout.furthestRight}, past the window controls at ${layout.room}`,
    });
  }
  return faults;
}

/** Checks there is at most one scroll area under the pointer at each of `targets`. */
export async function expectOneScrollAreaUnder(
  targets: readonly Locator[],
  name: string,
): Promise<void> {
  for (const [index, target] of targets.entries()) {
    const areas = await scrollAreasUnder(target);
    expect(
      areas.length,
      `${name}, ${index + 1} of ${targets.length}: ${areas.join(" in ")}`,
    ).toBeLessThanOrEqual(1);
  }
}

/**
 * Each element in `root` (itself included) that scrolls sideways: a scroll area, or anything set to
 * `overflow-x: auto` or `scroll`, whose content is wider than it (#1007, #1719). Empty when none.
 */
export function scrollingSideways(root: Locator): Promise<string[]> {
  return root.evaluate((top) =>
    [top, ...top.querySelectorAll<HTMLElement>("*")]
      .filter((element) => {
        const { overflowX } = getComputedStyle(element);
        const scrolls =
          (element as HTMLElement).dataset.slot === "scroll-area-viewport" ||
          overflowX === "auto" ||
          overflowX === "scroll";
        return scrolls && element.scrollWidth > element.clientWidth + 1;
      })
      .map((element) => `${element.className} (${element.scrollWidth} > ${element.clientWidth})`),
  );
}
