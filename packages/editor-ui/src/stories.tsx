/**
 * Helpers for stories (#2689), as `@webforge/editor-ui/stories`: the notices drawn in the story's
 * appearance, as the app draws them. Not `./testing`, which is for Vitest only and settles toasts
 * after each test: Storybook loads no Vitest. The app never imports this entry.
 */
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
