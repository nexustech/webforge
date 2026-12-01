import { expect, type Locator, type Page } from "@playwright/test";
import { COMPONENT } from "@webforge/engine/puck-dom";
import { timeForRun } from "./budget.js";

/** Puck's wrapper around each element on the canvas. */
const WRAPPER = COMPONENT;

/**
 * `target`'s box once it is visible and keeps still: the same across two animation frames. A box
 * read while the canvas still moves (scrolling a new element into view, laying out once its styles
 * arrive) points beside it by the time the pointer gets there (#1147).
 */
export async function stillBox(
  target: Locator,
): Promise<NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>> {
  await expect(target).toBeVisible();
  const twoFrames = () =>
    target.evaluate(
      (element) =>
        new Promise((resolve) =>
          element.ownerDocument.defaultView?.requestAnimationFrame(() =>
            element.ownerDocument.defaultView?.requestAnimationFrame(resolve),
          ),
        ),
    );
  await expect
    .poll(
      async () => {
        const before = JSON.stringify(await target.boundingBox());
        await twoFrames();
        return before === JSON.stringify(await target.boundingBox());
      },
      { message: "the target keeps still" },
    )
    .toBe(true);
  const box = await target.boundingBox();
  if (box === null) throw new Error("The target has no box");
  return box;
}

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

/** What a canvas click takes: Playwright's click options, but never `force`, which this decides. */
type CanvasClickOptions = Omit<NonNullable<Parameters<Locator["click"]>[0]>, "force" | "trial">;

/**
 * Clicks `target` on the canvas as a user does (#465). Puck's wrapper around each element takes
 * the pointer for everything in it, and it is a group, not a button, so the element's links and
 * text aren't controls inside a control. Playwright clicks only an element it hits itself, or one
 * inside a button or link it hits, so it would refuse. This checks what Playwright checks, skipping
 * only that one check, and then clicks with force:
 * - `target` is visible and enabled, and stable: its box the same across two animation frames;
 * - the point clicked hits `target`, something in it, or the wrapper around it, so a click that
 *   something else would catch (another element's bar) still fails;
 * - in the editor's window, that point is the canvas, not a dialog or panel over it, once any
 *   dialog that has just closed is gone (#1478).
 */
export async function clickOnCanvas(
  target: Locator,
  options: CanvasClickOptions = {},
): Promise<void> {
  // A dialog fades out over the editor once it has closed, and until it's gone the window takes no
  // clicks: its overlay holds the pointer, and the page has it turned off. An open dialog's overlay
  // isn't waited for: the check below says the canvas is covered.
  await expect(
    target
      .page()
      .locator(
        '[data-slot="dialog-overlay"][data-state="closed"], [data-slot="alert-dialog-overlay"][data-state="closed"]',
      ),
    "a closed dialog fading out over the canvas",
  ).toHaveCount(0);
  await expect(target).toBeEnabled();
  const box = await stillBox(target);
  const position = options.position ?? { x: box.width / 2, y: box.height / 2 };
  const hit = await target.evaluate(
    (element, { point, wrapper }) => {
      const rect = element.getBoundingClientRect();
      const at = element.ownerDocument.elementFromPoint(rect.left + point.x, rect.top + point.y);
      if (at === null) return "nothing";
      if (at === element || element.contains(at)) return "the target";
      if (at === element.closest(wrapper)) return "its wrapper";
      return `${at.tagName.toLowerCase()}.${at.className}`;
    },
    { point: position, wrapper: WRAPPER },
  );
  expect(["the target", "its wrapper"], `the click hits ${hit}`).toContain(hit);
  const over = await target.page().evaluate(
    ({ x, y }) => {
      const at = document.elementFromPoint(x, y);
      return at?.tagName === "IFRAME" ? null : `${at?.tagName.toLowerCase()}.${at?.className}`;
    },
    { x: box.x + position.x, y: box.y + position.y },
  );
  expect(over, `the canvas is covered by ${over}`).toBeNull();
  await target.click({ ...options, position, force: true });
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
