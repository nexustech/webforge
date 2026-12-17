import { withThemeByDataAttribute } from "@storybook/addon-themes";
import type { Preview } from "@storybook/react-vite";
import { ToastsStayInStories, toast } from "../src/components/ui/sonner.js";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import "./preview.css";

/** Themes for the toolbar; the same `data-theme` attribute the desktop app sets on <html>. */
const THEMES = { dark: "dark", light: "light" } as const;

const preview: Preview = {
  decorators: [
    // A toast stays until the story's screenshot, however late (#2553): Sonner's 4 s isn't a
    // story's to wait out.
    (Story) => (
      <ToastsStayInStories>
        <TooltipProvider>
          <Story />
        </TooltipProvider>
      </ToastsStayInStories>
    ),
    withThemeByDataAttribute({
      themes: THEMES,
      defaultTheme: "dark",
      attributeName: "data-theme",
      parentSelector: "html",
    }),
  ],
  // ...and goes when it's left: in Storybook's own window, the next story would show it too.
  beforeEach: () => () => {
    toast.dismiss();
  },
  parameters: {
    layout: "padded",
    backgrounds: { disable: true },
    // A play that throws, or whose check fails, shows the error display, which fails
    // e2e/visual. Storybook's component testing turns that off, and only logs it (#1835).
    throwPlayFunctionExceptions: true,
  },
};

export default preview;
