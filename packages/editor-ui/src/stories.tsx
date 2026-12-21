/**
 * Helpers for stories (#2689), as `@webforge/editor-ui/stories`: the notices drawn in the story's
 * appearance, as the app draws them, and a press that must move nothing (#2692). Not `./testing`,
 * which is for Vitest only and settles toasts after each test: Storybook loads no Vitest. The app
 * never imports this entry.
 */
import { expect, userEvent } from "storybook/test";
import { Toaster } from "./components/ui/sonner.js";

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

/**
 * Its laid-out size, which a transform leaves alone: a dialog zooms in as it opens, and its scale
 * in the bounding box would read as a change while a play runs.
 */
const sizeOf = (element: HTMLElement) => `${element.offsetWidth} × ${element.offsetHeight}`;

/**
 * Presses `button`, waits for `pressed` (what it says once pressed), and expects it and each of
 * `around` (its row, its column) to keep their size (#2692): a label that swaps moves nothing, and
 * the button stays under the pointer.
 */
export async function pressKeepsSizes(
  button: HTMLElement,
  pressed: () => Promise<unknown>,
  ...around: readonly HTMLElement[]
): Promise<void> {
  const watched = [button, ...around];
  const before = watched.map(sizeOf);
  await userEvent.click(button);
  await pressed();
  const after = watched.map(sizeOf);
  watched.forEach((element, index) => {
    const name = index === 0 ? "the button" : `${element.tagName.toLowerCase()} round it`;
    expect(after[index], `${name}'s size after the press`).toBe(before[index]);
  });
}
