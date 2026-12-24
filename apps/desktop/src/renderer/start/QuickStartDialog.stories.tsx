import type { Meta, StoryObj } from "@storybook/react-vite";
import { optionalLabel } from "@webforge/editor-ui";
import { formatNumber, plural, t } from "@webforge/i18n";
import { STYLE_BRIEF_MAX } from "@webforge/model";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { QuickStartDialog } from "./QuickStartDialog.js";
import { emptyAnswers } from "./quick-start.js";

// The quick start (QS-1, 3.11b): four steps, each optional. Creating does nothing here.

const cafe: TemplateSummary = {
  id: "cafe",
  category: "food",
  example: true,
  pages: 4,
  pageList: [
    { id: "cafe-home", title: "Home", home: true },
    { id: "cafe-menu", title: "Menu", home: false },
    { id: "cafe-about", title: "About us", home: false },
    { id: "cafe-visit", title: "Visit us", home: false },
  ],
  theme: "bistro",
  thumbnail: null,
};
const salon: TemplateSummary = {
  ...cafe,
  id: "salon",
  category: "beauty",
  example: false,
  pages: 2,
  pageList: [
    { id: "salon-home", title: "Home", home: true },
    { id: "salon-book", title: "Book", home: false },
  ],
  theme: "atelier",
};

const meta = {
  title: "Start/QuickStartDialog",
  component: QuickStartDialog,
  args: {
    open: true,
    templates: [cafe, salon],
    onCreate: () => undefined,
    onTryExample: () => undefined,
    onChooseTemplate: () => undefined,
    onCancel: () => undefined,
  },
} satisfies Meta<typeof QuickStartDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The dialog, in its portal on the page. */
const dialog = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

/** Your business, answered: the type, the name and what it does. */
async function answerBusiness(canvasElement: HTMLElement) {
  const body = dialog(canvasElement);
  await userEvent.click(await body.findByRole("radio", { name: t("template.category.food") }));
  const name = body.getByLabelText(t("quickStart.name"));
  await userEvent.clear(name);
  await userEvent.type(name, "Rosa's Bakery");
  await userEvent.type(body.getByLabelText(t("quickStart.whatYouDo")), "Bread and cakes");
}

/** The step named `step`, from the list of steps, once the dialog shows it (#1106). */
async function goTo(canvasElement: HTMLElement, step: string) {
  const button = dialog(canvasElement).getByRole("button", { name: new RegExp(`${step}$`) });
  await userEvent.click(button);
  await waitFor(() => expect(button).toHaveAttribute("aria-current", "step"));
}

/** As it opens: *Your business*, nothing answered. */
export const Business: Story = {};

/** *Your business*, answered. */
export const BusinessAnswered: Story = {
  play: ({ canvasElement }) => answerBusiness(canvasElement),
};

/** *Your business* while the assistant is on: a paragraph about it, for the pages' words (QS-7). */
export const BusinessWithAssistant: Story = { args: { askAbout: true } };

/**
 * *Your business* while the assistant is on, scrolled to *Tell us about your business*: the
 * paragraph written, and its hint that it's kept as the site's style brief (AS-1, 5.54).
 */
export const BusinessWithAssistantAbout: Story = {
  args: { askAbout: true },
  play: async ({ canvasElement }) => {
    await answerBusiness(canvasElement);
    const about = dialog(canvasElement).getByLabelText(t("quickStart.about"));
    await userEvent.type(about, "A family bakery in Leeds. Warm and calm, nothing loud.");
    const hint = dialog(canvasElement).getByText(t("quickStart.aboutHint"));
    hint.scrollIntoView({ block: "end" });
    // The screenshot is taken as the play ends: the hint in view (#1106).
    await waitFor(() =>
      expect(hint.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight),
    );
  },
};

/** *A look*: the business type's templates, its first chosen in its theme, and its example. */
export const Look: Story = {
  play: async ({ canvasElement }) => {
    await answerBusiness(canvasElement);
    await goTo(canvasElement, t("quickStart.step.look"));
  },
};

/** *Pages*: the template's pages, one left out, and the type's suggestions, one ticked. */
export const Pages: Story = {
  play: async ({ canvasElement }) => {
    await answerBusiness(canvasElement);
    await goTo(canvasElement, t("quickStart.step.pages"));
    const body = dialog(canvasElement);
    await userEvent.click(body.getByRole("checkbox", { name: "Visit us" }));
    await userEvent.click(body.getByRole("checkbox", { name: t("recipe.food-private-hire") }));
    // The screenshot is taken as the play ends: the Pages step, as the play left it (#1106).
    await waitFor(() => {
      expect(body.getByRole("checkbox", { name: "Visit us" })).not.toBeChecked();
      expect(body.getByRole("checkbox", { name: t("recipe.food-private-hire") })).toBeChecked();
    });
  },
};

/** *Pages* on one page (GA10, 5.9): the pages kept become sections of the home page. */
export const PagesOnOnePage: Story = {
  play: async ({ canvasElement }) => {
    await answerBusiness(canvasElement);
    await goTo(canvasElement, t("quickStart.step.pages"));
    const body = dialog(canvasElement);
    await userEvent.click(body.getByText(t("quickStart.layout.onePage"), { exact: true }));
    await body.findByText(t("quickStart.onePageText"));
  },
};

/** *Pages* with no business type chosen: Blank's pages, and no suggestions yet. */
export const PagesWithoutType: Story = { args: { initialStep: "pages" } };

/** *Colours and details*: the theme's own colours, three palettes, a colour, the logo; the details. */
export const Details: Story = { args: { initialStep: "details" } };

/** A web address in the wrong form stops Create, and says why. */
export const DetailsProblem: Story = {
  args: { initialStep: "details" },
  play: async ({ canvasElement }) => {
    const body = dialog(canvasElement);
    fireEvent.change(await body.findByLabelText(optionalLabel(t("site.settings.webAddress"))), {
      target: { value: "http://rosas.example" },
    });
    await userEvent.click(body.getByRole("button", { name: t("quickStart.create") }));
    await body.findByText(t("site.settings.error.webAddress"));
  },
};

/** The style brief's field on the last step, once it's drawn. */
const styleBrief = (canvasElement: HTMLElement) =>
  dialog(canvasElement).findByLabelText(optionalLabel(t("site.settings.styleBrief")));

/**
 * *Colours and details* as an AI app's brief opens it, with the style brief it gave (AS-1, #2773)
 * over the contact details. Its count shows as the text nears its limit and moves nothing below.
 */
export const DetailsWithStyleBrief: Story = {
  args: {
    initialStep: "details",
    initialAnswers: {
      ...emptyAnswers(),
      category: "food",
      template: "cafe",
      theme: "bistro",
      name: "Rosa's Bakery",
      styleBrief:
        "Warm and calm, like the shop: cream and soft browns. For families in Leeds. Nothing loud.",
    },
  },
  play: async ({ canvasElement }) => {
    const brief = await styleBrief(canvasElement);
    const below = dialog(canvasElement).getByRole("heading", { name: t("quickStart.details") });
    const top = () => below.getBoundingClientRect().top - brief.getBoundingClientRect().top;
    // Opening, the dialog grows to its size, which would change what is measured.
    await waitFor(() =>
      expect(dialog(canvasElement).getByRole("dialog").getAnimations()).toHaveLength(0),
    );
    const before = top();
    const words = (brief as HTMLTextAreaElement).value;
    const near = "a".repeat(STYLE_BRIEF_MAX * 0.8);
    fireEvent.change(brief, { target: { value: near } });
    await dialog(canvasElement).findByText(
      plural("form.count", STYLE_BRIEF_MAX, { length: formatNumber(near.length) }),
    );
    await expect(top()).toBe(before);
    fireEvent.change(brief, { target: { value: words } });
    await waitFor(() => expect(brief).toHaveValue(words));
  },
};

/** A style brief made longer than its limit stops Create: kept whole, marked and focused (#2773). */
export const DetailsStyleBriefTooLong: Story = {
  args: DetailsWithStyleBrief.args ?? {},
  play: async ({ canvasElement }) => {
    const brief = await styleBrief(canvasElement);
    const line = "Warm and calm, for families; cream and soft browns, nothing loud. ";
    fireEvent.change(brief, {
      target: { value: line.repeat(Math.ceil(STYLE_BRIEF_MAX / line.length) + 1).trim() },
    });
    await userEvent.click(
      dialog(canvasElement).getByRole("button", { name: t("quickStart.create") }),
    );
    await dialog(canvasElement).findByText(plural("form.error.tooLong", STYLE_BRIEF_MAX));
    await waitFor(() => expect(brief).toHaveFocus());
  },
};
