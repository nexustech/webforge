import type { Decorator } from "@storybook/react-vite";
import { type EditorLevel, EditorLevelProvider } from "@webforge/editor-ui";
import type { ReactNode } from "react";

/**
 * A wrapper for Testing Library's `render` that draws what it renders at the editor's `level`, as
 * the app gives it (#1738): Simple mode is the default, with no codes; Advanced shows them.
 *
 * @example render(<ThemeStudio … />, { wrapper: atLevel("advanced") })
 */
export function atLevel(level: EditorLevel) {
  return function AtLevel({ children }: { readonly children: ReactNode }) {
    return <EditorLevelProvider level={level}>{children}</EditorLevelProvider>;
  };
}

/** A story's decorator that draws it in Advanced mode, as {@link atLevel} does a test's render. */
export const inAdvancedMode: Decorator = (Story) => (
  <EditorLevelProvider level="advanced">
    <Story />
  </EditorLevelProvider>
);
