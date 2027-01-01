/**
 * Helpers for stories (#2689), as `@webforge/editor-ui/stories`: the notices drawn in the story's
 * appearance, as the app draws them, a story of one of them, a wait for a dialog to take clicks (#2829), a press that must
 * move nothing (#2692), and a label that must wrap from its own left edge (#2695). Not `./testing`,
 * which is for Vitest only and settles toasts after each test: Storybook loads no Vitest. The app
 * never imports this entry.
 */
import { useEffect } from "react";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { Toaster, toast } from "./components/ui/sonner.js";

/** Storybook's globals, as a story's render gets them: the theme toolbar's choice among them. */
type StoryGlobals = { readonly theme?: unknown };

/**
 * The window's appearance a story is drawn in, from the theme toolbar: light when it says so, and
 * dark otherwise, as the toolbar's default is.
 */
export function storyTheme(globals: StoryGlobals): "dark" | "light" {
  return globals.theme === "light" ? "light" : "dark";
}

/**
 * Where a story's notices appear: the app's `Toaster`, as `App.tsx` mounts it, in the story's
 * appearance. A component that mounts its own `Toaster` (the start screen) takes
 * {@link storyTheme} instead.
 */
export function StoryToaster({ globals }: { readonly globals: StoryGlobals }) {
  return <Toaster theme={storyTheme(globals)} />;
}

/** A notice, put up as what it's about does it, which stays for the screenshot. */
function Showing({ show }: { readonly show: () => void }) {
  useEffect(() => {
    show();
    return () => {
      toast.dismiss();
    };
  }, [show]);
  return null;
}

/**
 * A story of one notice, which `show` puts up with no end to its time, drawn once `words` are
 * there. For a story file whose component is `Toaster`, laid out `fullscreen`.
 */
export const noticeStory = (show: () => void, words: string | RegExp) => ({
  render: (_args: unknown, { globals }: { readonly globals: StoryGlobals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Showing show={show} />
    </div>
  ),
  play: async () => {
    await screen.findByText(words);
  },
});

/**
 * `found`, once it takes clicks: a dialog that has just opened doesn't for a moment, as the page
 * behind it stops taking them first (#2829). For a play's first click or typing in a dialog.
 */
export async function takingClicks<T extends Element>(found: T | Promise<T>): Promise<T> {
  const element = await found;
  await waitFor(() => expect(getComputedStyle(element).pointerEvents).not.toBe("none"));
  return element;
}

/**
 * Its laid-out size, which a transform leaves alone: a dialog zooms in as it opens, and its scale
 * in the bounding box would read as a change while a play runs.
 */
const sizeOf = (element: HTMLElement) => `${element.offsetWidth} × ${element.offsetHeight}`;

/** `element`'s nearest holder that matches `selector`; a play that finds none fails, naming `what`. */
function holderOf(element: HTMLElement, selector: string, what: string): HTMLElement {
  const holder = element.closest<HTMLElement>(selector);
  if (holder === null) throw new Error(`No ${selector} round ${what}`);
  return holder;
}

/**
 * Presses `button`, waits for it to say `says`, and expects it and what's `around` it to keep their
 * size (#2692): a label that swaps moves nothing, and the button stays under the pointer. Each of
 * `around` is a selector for the button's nearest holder that matches it: its row, its list.
 */
export async function pressKeepsSizes(
  button: HTMLElement,
  says: string,
  ...around: readonly string[]
): Promise<void> {
  const holders = around.map((selector) => holderOf(button, selector, "the button"));
  const watched = [button, ...holders];
  const before = watched.map(sizeOf);
  await userEvent.click(button);
  await within(button).findByText(says);
  const after = watched.map(sizeOf);
  watched.forEach((_, index) => {
    const name = index === 0 ? "the button" : `${around[index - 1]} round it`;
    expect(after[index], `${name}'s size after the press`).toBe(before[index]);
  });
}

/** A box on the screen, as `getBoundingClientRect` and `getClientRects` give one. */
type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/**
 * What's wrong with a label's lines, `lines` (a range's boxes over its text), as a wrapped label
 * inside `holder` (#2695): one line only, a line that starts anywhere but where the first does (a
 * centred label), or one past the holder's right edge. Empty when it wraps as it should.
 */
export function wrapFaults(lines: readonly Box[], holder: Box): readonly string[] {
  // One box a line: a line's text can come in more than one box, side by side at the same top.
  const starts = new Map<number, number>();
  for (const line of lines) {
    const top = Math.round(line.top);
    starts.set(top, Math.min(starts.get(top) ?? line.left, line.left));
  }
  const lefts = [...starts.entries()].sort(([a], [b]) => a - b).map(([, left]) => left);
  const faults: string[] = [];
  if (lefts.length < 2) faults.push(`it's on ${lefts.length} line, not wrapped`);
  const first = lefts[0] ?? 0;
  lefts.forEach((left, index) => {
    // Rounding: a line drawn at a fractional scale can start a fraction of a pixel apart.
    if (Math.abs(left - first) > 1) {
      faults.push(`line ${index + 1} starts at ${Math.round(left)}, not ${Math.round(first)}`);
    }
  });
  const right = Math.max(...lines.map((line) => line.right));
  if (right > holder.right + 1) {
    faults.push(`it reaches ${Math.round(right)}, past its holder's ${Math.round(holder.right)}`);
  }
  return faults;
}

/**
 * Expects `label`'s text to wrap inside its nearest holder that matches `inside` (#2695): on two
 * lines or more, each starting at the first one's left edge, none past the holder's right edge.
 */
export function expectWrapsInside(label: HTMLElement, inside: string): void {
  const holder = holderOf(label, inside, "the label");
  const range = document.createRange();
  range.selectNodeContents(label);
  const lines = [...range.getClientRects()].filter((box) => box.width > 0);
  expect(wrapFaults(lines, holder.getBoundingClientRect()), "how the label wraps").toEqual([]);
}

/** Expects `element` not to be cut off above or below `around`, which scrolls or clips it. */
export function expectWithinHeight(element: HTMLElement, around: HTMLElement): void {
  const { top, bottom } = element.getBoundingClientRect();
  const holder = around.getBoundingClientRect();
  const name = element.textContent;
  expect(top, `the top edge of "${name}"`).toBeGreaterThanOrEqual(holder.top);
  expect(bottom, `the bottom edge of "${name}"`).toBeLessThanOrEqual(holder.bottom);
}
