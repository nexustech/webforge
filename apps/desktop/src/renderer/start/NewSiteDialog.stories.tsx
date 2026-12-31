import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { within } from "storybook/test";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { NewSiteDialog } from "./NewSiteDialog.js";

// New Site (2.14a, LF-11): name and theme, then Blank or a template. Creating does nothing here.

const bakery: TemplateSummary = {
  id: "cafe",
  category: "food",
  example: true,
  pages: 2,
  pageList: [],
  theme: "bistro",
  thumbnail: null,
};

const meta = {
  title: "Start/NewSiteDialog",
  component: NewSiteDialog,
  args: {
    open: true,
    templates: [bakery],
    onCreate: () => undefined,
    onCancel: () => undefined,
  },
} satisfies Meta<typeof NewSiteDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** As it opens: Blank chosen, in the light theme, with the templates beside it. */
export const Templates: Story = {};

/** No templates yet: only Blank. */
export const NoTemplates: Story = { args: { templates: [] } };

/** The templates couldn't be listed (#3138): said in their place, with Blank still there. */
export const TemplatesFailed: Story = { args: { templates: [], templatesFailed: true } };

/**
 * No site was made (#3162): said beside the buttons, in its longest words, with everything chosen
 * still there.
 */
export const Refused: Story = {
  args: {
    refused: {
      message: t("site.notMade.saved", {
        file: LONG_NAMES.fileName,
        folder: LONG_NAMES.folder,
      }),
    },
  },
};

/** While the system's Save window asks where the site goes (#3162): held, saying what it waits for. */
export const WaitingForFile: Story = { args: { making: "file" } };

/** The site being made, once that has taken a while: Create is busy, and the rest held. */
export const Making: Story = {
  args: { making: "main" },
  play: async ({ canvasElement }) => {
    await within(canvasElement.ownerDocument.body).findByText(t("newSite.making"), undefined, {
      timeout: LOADING_DELAY_MS * 4,
    });
  },
};

/** The dialog's control labelled `name`, in its portal on the page. */
function control(canvasElement: HTMLElement, selector: string, name: string): HTMLElement {
  const found = [...canvasElement.ownerDocument.querySelectorAll<HTMLElement>(selector)].find(
    (element) => (element.getAttribute("aria-label") ?? element.textContent ?? "").includes(name),
  );
  if (found === undefined) throw new Error(`No ${selector} ${name}`);
  return found;
}

/** A template chosen: the theme switches to the template's. */
export const TemplateChosen: Story = {
  play: ({ canvasElement }) => {
    control(canvasElement, "label", t("template.cafe.name")).click();
  },
};

/** A template's Details: its larger preview and description. */
export const DetailsOpen: Story = {
  play: ({ canvasElement }) => {
    control(
      canvasElement,
      "button",
      t("newSite.detailsOf", { name: t("template.cafe.name") }),
    ).click();
  },
};
