import { expect, type Locator, type Page } from "@playwright/test";
import { CANVAS, COMPONENT_ATTRIBUTE } from "@webforge/engine/puck-dom";
import { PADDED_COLUMN_CLASS } from "@webforge/model";
import { timeForRun } from "./budget.js";
import { coveredAt, settled, stillForFrames } from "./settled.js";

/**
 * The canvas toolbar's size readout, "1600 × 640 @ 100%", or "" before the canvas has measured the
 * page. It is read from the button's name: in a narrow toolbar the button is an icon (#1008).
 */
export async function sizeReadout(page: Page): Promise<string> {
  const label = await page
    .getByRole("toolbar", { name: "Canvas" })
    .getByRole("button", { name: /^Page size / })
    .getAttribute("aria-label", { timeout: 250 })
    .catch(() => null);
  return /^Page size (.*): choose a device$/.exec(label ?? "")?.[1] ?? "";
}

/**
 * Scrolls the canvas fully to `side`, as its scrollbar would, and returns how far it's scrolled:
 * at a zoom that shows the page wider than the canvas, the rest of the page is to the side (#1850).
 */
export function scrollCanvas(page: Page, side: "left" | "right"): Promise<number> {
  return page
    .locator(CANVAS)
    .first()
    .evaluate((scroller, to) => {
      scroller.scrollLeft = to === "left" ? 0 : scroller.scrollWidth;
      return scroller.scrollLeft;
    }, side);
}

/**
 * Waits until the canvas has settled at Fit: its Zoom box says Fit, and the canvas frame's box and
 * the size readout (the size and scale the canvas drew) are the same four times in a row, a quarter
 * of a second apart. A test chooses a zoom only then, after a launch, a window resize or a device
 * view: until the editor's layout settles, the canvas column still changes size, and Puck fits the
 * page again when it does (#134), so a zoom chosen before goes back to Fit (#1806). Returns the
 * readout's text, "1024 × 1367 @ 33%".
 */
export async function settledFit(page: Page): Promise<string> {
  const toolbar = page.getByRole("toolbar", { name: "Canvas" });
  const zoom = toolbar.getByRole("combobox", { name: "Zoom" });
  const frame = page.locator(".editor__canvas iframe");
  const seen: string[] = [];
  await expect
    .poll(
      async () => {
        const drawn = (await sizeReadout(page)) || "no readout";
        seen.push(
          `${await zoom.inputValue()}, ${drawn}, ${JSON.stringify(await frame.boundingBox())}`,
        );
        const last = seen.slice(-4);
        // What it saw, when it fails: the last four samples.
        return last.length === 4 && last.every((sample) => sample === last[0])
          ? last[0]
          : `still changing: ${last.join(" | ")}`;
      },
      { intervals: [250], message: "the canvas settled at Fit", timeout: timeForRun(10_000) },
    )
    .toMatch(/^fit, \d+ × \d+ @ \d+%, \{/);
  return /^fit, (.*?), \{/.exec(seen.at(-1) ?? "")?.[1] ?? "";
}

/** Where a click's press landed on its target's page, and whether it was on its target (#2263). */
type Press = {
  /** The press's point on its page, in the page's pixels. */
  readonly x: number;
  readonly y: number;
  /** What it hit, by its tag and Puck's id for the element it's in: never its text. */
  readonly hit: string;
  /** Whether that's the target, inside it, or the Puck wrapper around it, as `settled` counts it. */
  readonly onTarget: boolean;
  /** The target's box at the press, on its page. */
  readonly box: string;
};

/**
 * Watches `target`'s page for the next press, in the capture phase, so the click's own press is
 * seen before anything handles it, and returns a function that takes the watch off and says where
 * that press landed: `null` if no press reached the page, `undefined` if the page went with the click
 * (a reload takes the listener and its record with it). One listener, for one click, so it can't
 * change another click's timing. A click that `settled` and `stillForFrames` passed has still, once
 * in 40 runs on Linux CI, selected the element below its target (#2130, #2263): this says whether
 * the press itself landed there.
 */
async function watchPress(target: Locator): Promise<() => Promise<Press | null | undefined>> {
  const watch = await target.evaluateHandle(
    (element, { attribute }) => {
      const tenth = (value: number) => Math.round(value * 10) / 10;
      const named = (node: Element) => {
        const tag = node.tagName.toLowerCase();
        const own = node.getAttribute(attribute);
        if (own !== null) return `${tag}[${attribute}="${own}"]`;
        const owner = node.parentElement?.closest(`[${attribute}]`);
        const id = owner?.getAttribute(attribute);
        return id === undefined || id === null ? tag : `${tag} in [${attribute}="${id}"]`;
      };
      const state: { press: Press | null; stop: () => void } = { press: null, stop: () => {} };
      const record = (event: PointerEvent) => {
        if (state.press !== null) return;
        const hit = event.target instanceof Element ? event.target : null;
        const rect = element.getBoundingClientRect();
        state.press = {
          x: tenth(event.clientX),
          y: tenth(event.clientY),
          hit: hit === null ? "nothing" : named(hit),
          onTarget:
            hit !== null &&
            (hit === element || element.contains(hit) || hit === element.closest(`[${attribute}]`)),
          box: `${tenth(rect.x)}, ${tenth(rect.y)} ${tenth(rect.width)} × ${tenth(rect.height)}`,
        };
      };
      const document = element.ownerDocument;
      document.addEventListener("pointerdown", record, { capture: true });
      state.stop = () => document.removeEventListener("pointerdown", record, { capture: true });
      return state;
    },
    { attribute: COMPONENT_ATTRIBUTE },
  );
  return async () => {
    const press = await watch
      .evaluate((state) => {
        state.stop();
        return state.press;
      })
      .catch(() => undefined);
    await watch.dispose().catch(() => undefined);
    return press;
  };
}

/** Clicks `target` with force, and fails if the press landed anywhere but on it (#2263). */
async function pressOn(target: Locator, options: Parameters<Locator["click"]>[0]): Promise<void> {
  const landed = await watchPress(target);
  await target.click({ ...options, force: true });
  const press = await landed();
  // A click that reloaded its page took the record with it: there's nothing to check.
  if (press === undefined) return;
  if (press === null) throw new Error("the click on its target didn't reach its target's page");
  if (!press.onTarget) {
    throw new Error(
      `the click on its target landed at ${press.x}, ${press.y} on ${press.hit}, its target at ${press.box}`,
    );
  }
}

/** How long a canvas click settles its target again, at most, if it moves just before the press. */
const STILL_MS = 15_000;

/** What a canvas click takes: Playwright's click options, but never `force`, which this decides. */
type CanvasClickOptions = Omit<NonNullable<Parameters<Locator["click"]>[0]>, "force" | "trial"> & {
  /**
   * `false` for a click that must be made at once, such as one straight after typing (ADR 0004):
   * no waiting for the target to settle and hold still, only the scroll into view (a couple of
   * frames, as Playwright's own click), but the point must still hit it, once ({@link coveredAt}),
   * so a click something covers fails rather than landing there (#2238).
   */
  readonly settle?: boolean;
};

/**
 * Clicks `target` on the canvas as a user does (#465). Puck's wrapper around each element takes
 * the pointer for everything in it, and it is a group, not a button, so the element's links and
 * text aren't controls inside a control. Playwright clicks only an element it hits itself, or one
 * inside a button or link it hits, so it would refuse. This checks what Playwright checks, skipping
 * only that one check, and then clicks with force:
 * - `target` is visible and enabled, and settled ({@link settled}): in the same place across two
 *   looks, and the point clicked hits `target`, something in it, or the wrapper around it, so a
 *   click that something else would catch (another element's bar) still fails; and in the
 *   editor's window that point is the canvas, not a dialog or panel over it nor off its edge
 *   (#1850), once any dialog that has just closed is gone (#1478).
 * - and still across two animation frames just before the click, or settled again
 *   ({@link stillForFrames}, #2130).
 *
 * With `settle: false`, only the point is checked, once, and the click is made at once. Either way,
 * the click fails if its press landed anywhere but on `target`, saying where ({@link watchPress},
 * #2263).
 */
export async function clickOnCanvas(
  target: Locator,
  { settle = true, ...options }: CanvasClickOptions = {},
): Promise<void> {
  // A dialog fades out over the editor once it has closed, and until it's gone the window takes no
  // clicks: its overlay holds the pointer, and the page has it turned off. An open dialog's overlay
  // isn't waited for: `settled` says what covers the canvas.
  await expect(
    target
      .page()
      .locator(
        '[data-slot="dialog-overlay"][data-state="closed"], [data-slot="alert-dialog-overlay"][data-state="closed"]',
      ),
    "a closed dialog fading out over the canvas",
  ).toHaveCount(0);
  await expect(target).toBeVisible();
  await expect(target).toBeEnabled();
  if (!settle) {
    // Into view first, as Playwright's click scrolls, so the point checked is the one clicked.
    await target.scrollIntoViewIfNeeded();
    const covered = await coveredAt(target, options.position);
    if (covered !== null) throw new Error(`the click's point on its target hits ${covered}`);
    await pressOn(target, options);
    return;
  }
  const settleTarget = () =>
    settled(
      target,
      "the click's target",
      options.position === undefined ? {} : { at: options.position },
    );
  // One deadline for settling again, well inside a test's time, so its own message is the one a
  // failure gives.
  const until = Date.now() + timeForRun(STILL_MS);
  let box = await settleTarget();
  while (!(await stillForFrames(target))) {
    if (Date.now() > until) {
      throw new Error(
        `the click's target kept moving as it was about to be clicked, for ${timeForRun(STILL_MS)} ms`,
      );
    }
    console.log("[settle] the click's target moved as it was about to be clicked (#2130)");
    box = await settleTarget();
  }
  const position = options.position ?? { x: box.width / 2, y: box.height / 2 };
  await pressOn(target, { ...options, position });
}

/**
 * Starts editing `field`, Puck's inline text on the canvas, as a user does: points at it, which
 * makes it editable, clicks into it and waits for the caret. Puck makes the field editable only
 * while it is hovered or focused (`contenteditable` is "false" otherwise), and it knows the hover
 * only from a pointer moving onto it: a field drawn afresh under a still pointer, as a busy
 * computer can leave it, takes the click without taking the caret (#1147). So the pointer comes
 * off and back on until it is editable, and the click until it has the focus.
 */
export async function editOnCanvas(field: Locator): Promise<void> {
  const page = field.page();
  await expect(async () => {
    // Off the canvas, onto the editor's left panels, and back onto the field.
    const left = page.getByRole("region", { name: "Left panels" });
    await left.hover({ position: { x: 20, y: 40 } });
    // Forced as the click is: Puck's wrapper takes the pointer for everything in it (#465).
    await field.hover({ force: true });
    await expect(field).toHaveAttribute("contenteditable", "plaintext-only", { timeout: 5_000 });
    await clickOnCanvas(field);
    await expect(field).toBeFocused({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
}

/**
 * Selects `section` (the page's first Section by default) by clicking its own padding, once it has
 * settled, at the first of four points near its corners that nothing covers: 10 px in from its
 * left or right, 16 px from its bottom or top. What the canvas lays over a section moves with what
 * is selected, so the point is measured, not guessed: a grip or the floating + (#1831), or a
 * selected element's bar, which starts at the element's left edge, above it or below it, and on
 * Linux, with the text's format menu, spans the whole padding (#2238). Fails, saying what covers
 * each point, if all four are. Waits for the Edit panel to show it, headed `name`: another
 * section, a Hero say, is named for its kind.
 */
export async function selectSection(
  page: Page,
  section?: Locator,
  name = "Section",
): Promise<void> {
  const target =
    section ?? page.frameLocator(".editor__canvas iframe").locator(".site-section").first();
  await expect(target).toBeVisible();
  await target.scrollIntoViewIfNeeded();
  const box = await settled(target, "the section", { at: false });
  const corners = [
    { name: "bottom-left", x: 10, y: box.height - 16 },
    { name: "bottom-right", x: box.width - 10, y: box.height - 16 },
    { name: "top-left", x: 10, y: 16 },
    { name: "top-right", x: box.width - 10, y: 16 },
  ];
  const covered: string[] = [];
  let point: (typeof corners)[number] | undefined;
  for (const corner of corners) {
    const hit = await coveredAt(target, corner);
    if (hit === null) {
      point = corner;
      break;
    }
    covered.push(`${corner.name} hits ${hit}`);
  }
  if (point === undefined) {
    throw new Error(`no point of the section's padding is clear: ${covered.join("; ")}`);
  }
  // Which one, in the run's log: a change in where the canvas lays its bars shows here, rather
  // than moving the click without a word.
  console.log(
    `[select section] its padding's ${point.name} corner${covered.length === 0 ? "" : `, as ${covered.join("; ")}`}`,
  );
  await clickOnCanvas(target, { position: { x: point.x, y: point.y } });
  await expect(
    page.getByRole("region", { name: "Right panels" }).getByRole("heading", {
      name,
      exact: true,
    }),
  ).toBeVisible();
}

/** A box in the editor window's pixels. */
type PageBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/**
 * The band of the page `property`'s `side` of `element` takes, in the editor window: its padding
 * inside that edge (of its padded column, where it has one), or its margin outside it. What a
 * spacing grip's picker must never cover (#1830).
 */
export async function sideBandOnPage(
  element: Locator,
  property: "padding" | "margin",
  side: "top" | "right" | "bottom" | "left",
): Promise<PageBox> {
  const measured =
    property === "padding"
      ? element.locator(`:scope > .${PADDED_COLUMN_CLASS}`).or(element).first()
      : element;
  const edge = await measured.boundingBox();
  if (edge === null) throw new Error(`no box for the ${property}'s ${side}`);
  const { depth, width } = await measured.evaluate(
    (shown, { property, side }) => {
      const style = getComputedStyle(shown);
      const name = `${property}-${side}`;
      return {
        depth: Number.parseFloat(style.getPropertyValue(name)) || 0,
        width: (shown as HTMLElement).offsetWidth,
      };
    },
    { property, side },
  );
  // The canvas is drawn at its zoom: CSS pixels in the page, scaled in the window.
  const deep = depth * (width > 0 ? edge.width / width : 1);
  const inward = property === "padding";
  switch (side) {
    case "top":
      return { ...edge, y: inward ? edge.y : edge.y - deep, height: deep };
    case "bottom":
      return {
        ...edge,
        y: inward ? edge.y + edge.height - deep : edge.y + edge.height,
        height: deep,
      };
    case "left":
      return { ...edge, x: inward ? edge.x : edge.x - deep, width: deep };
    case "right":
      return { ...edge, x: inward ? edge.x + edge.width - deep : edge.x + edge.width, width: deep };
  }
}

/** Whether boxes `a` and `b` overlap, by more than a pixel's rounding. */
export function overlapping(a: PageBox, b: PageBox): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}
