import type { Meta, StoryObj } from "@storybook/react-vite";
import { optionalLabel } from "@webforge/editor-ui";
import { takingClicks } from "@webforge/editor-ui/stories";
import { plural, t } from "@webforge/i18n";
import { STYLE_BRIEF_MAX } from "@webforge/model";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { expectCountMovesNothing, longStyleBrief } from "../testing/stories.js";
import { QuickStartDialog } from "./QuickStartDialog.js";
import { emptyAnswers } from "./quick-start.js";

// The quick start (QS-1, 3.11b): four steps, each optional. Creating does nothing here.

const cafe: TemplateSummary = {
  id: "cafe",
  category: "food",
  example: true,
  pages: 4,
  pageList: [
    { id: "cafe-home", title: "Home", home: true, staysPage: false },
    { id: "cafe-menu", title: "Menu", home: false, staysPage: false },
    { id: "cafe-about", title: "About us", home: false, staysPage: false },
    { id: "cafe-visit", title: "Visit us", home: false, staysPage: false },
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
    { id: "salon-home", title: "Home", home: true, staysPage: false },
    { id: "salon-book", title: "Book", home: false, staysPage: false },
  ],
  theme: "atelier",
};
const launch: TemplateSummary = {
  ...cafe,
  id: "launch",
  category: "services",
  example: false,
  pages: 3,
  pageList: [
    { id: "launch-home", title: "Home", home: true, staysPage: false },
    { id: "launch-pricing", title: "Pricing", home: false, staysPage: false },
    { id: "launch-privacy", title: "Privacy", home: false, staysPage: true },
  ],
  theme: "clarity",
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
  await userEvent.click(
    await takingClicks(body.findByRole("radio", { name: t("template.category.food") })),
  );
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
export const BusinessWithAssistant: Story = {
  args: { askAbout: true, siteLanguage: "en-GB" },
};

/** `language` chosen in *Site language*, which brings what's said beside it into view (#3150). */
async function chooseLanguage(canvasElement: HTMLElement, language: string) {
  const choice = await dialog(canvasElement).findByRole("combobox", {
    name: t("quickStart.language"),
  });
  await userEvent.selectOptions(choice, language);
  const hint = document.getElementById(choice.getAttribute("aria-describedby") ?? "");
  const step = hint?.closest("[data-radix-scroll-area-viewport]");
  // The screenshot is taken as the play ends: the hint in view, by the dialog's own doing (#1106).
  await waitFor(() => {
    if (!hint || !step) throw new Error("No note under the language.");
    expect(hint.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      step.getBoundingClientRect().bottom + 1,
    );
  });
}

/** French chosen, before anything is said about the business: the site starts in English (#3150). */
export const BusinessInFrench: Story = {
  args: { askAbout: true, siteLanguage: "en-GB" },
  play: ({ canvasElement }) => chooseLanguage(canvasElement, "fr"),
};

/** Arabic chosen, with the business described: the longest note, on the words and the layout. */
export const BusinessInArabic: Story = {
  args: { askAbout: true, siteLanguage: "en-GB" },
  play: async ({ canvasElement }) => {
    const about = await dialog(canvasElement).findByLabelText(t("quickStart.about"));
    await userEvent.type(about, "A family bakery in Leeds.");
    await chooseLanguage(canvasElement, "ar");
  },
};

/**
 * *Your business* while the assistant is on, scrolled to *Tell us about your business*: the
 * paragraph written, and its hint that it's kept as the site's style brief (AS-1, 5.54).
 */
export const BusinessWithAssistantAbout: Story = {
  args: { askAbout: true, siteLanguage: "en-GB" },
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

/** *A look* when the templates couldn't be listed (#3138): said in their place, Blank still there. */
export const LookTemplatesFailed: Story = {
  args: { templates: [], templatesFailed: true, initialStep: "look" },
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

/** One page of a template with a privacy page, which stays a page of its own (#1634). */
export const PagesOnOnePageWithPrivacy: Story = {
  args: { templates: [cafe, salon, launch] },
  play: async ({ canvasElement }) => {
    const body = dialog(canvasElement);
    await userEvent.click(
      await takingClicks(body.findByRole("radio", { name: t("template.category.services") })),
    );
    await goTo(canvasElement, t("quickStart.step.pages"));
    await userEvent.click(body.getByText(t("quickStart.layout.onePage"), { exact: true }));
    await body.findByText(t("quickStart.onePageTextPrivacy"));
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
    await userEvent.click(
      await takingClicks(body.getByRole("button", { name: t("quickStart.create") })),
    );
    await body.findByText(t("site.settings.error.webAddress"));
  },
};

/** The style brief's field on the last step, once it's drawn. */
const styleBrief = (canvasElement: HTMLElement) =>
  dialog(canvasElement).findByLabelText<HTMLTextAreaElement>(
    optionalLabel(t("site.settings.styleBrief")),
  );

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
    await expectCountMovesNothing(
      await styleBrief(canvasElement),
      dialog(canvasElement).getByRole("heading", { name: t("quickStart.details") }),
    );
  },
};

/** A style brief made longer than its limit stops Create: kept whole, marked and focused (#2773). */
export const DetailsStyleBriefTooLong: Story = {
  args: DetailsWithStyleBrief.args ?? {},
  play: async ({ canvasElement }) => {
    const brief = await styleBrief(canvasElement);
    fireEvent.change(brief, { target: { value: longStyleBrief(STYLE_BRIEF_MAX + 1) } });
    await userEvent.click(
      await takingClicks(
        dialog(canvasElement).getByRole("button", { name: t("quickStart.create") }),
      ),
    );
    await dialog(canvasElement).findByText(plural("form.error.tooLong", STYLE_BRIEF_MAX));
    await waitFor(() => expect(brief).toHaveFocus());
  },
};

/** No site was made (#3162): said beside the buttons, with every answer still there. */
export const Refused: Story = {
  args: { refused: { message: t("site.notMade") }, initialStep: "look" },
};

/** While the person is asked about the open site's unsaved changes (#3162): held, saying so. */
export const WaitingForAnswer: Story = { args: { making: "unsaved", initialStep: "look" } };
