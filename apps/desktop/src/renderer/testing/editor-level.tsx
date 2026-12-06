import type { Decorator } from "@storybook/react-vite";
import { EditorLevelProvider } from "@webforge/editor-ui";

/**
 * A story's decorator that draws it in Advanced mode (#1738), as `atLevel` from
 * `@webforge/editor-ui/testing` does a test's render. Here, not there: that entry loads Vitest,
 * which a story never does.
 */
export const inAdvancedMode: Decorator = (Story) => (
  <EditorLevelProvider level="advanced">
    <Story />
  </EditorLevelProvider>
);
