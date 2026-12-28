import { componentReason, optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import { useFaded } from "../box-text.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  DEFAULT_OPENING,
  DISCLOSURE_ICON_FIELD,
  DISCLOSURE_LOOKS,
  Disclosure,
  type DisclosureLook,
  disclosureLines,
  ICON_SIDES,
  OPEN_FIRST,
  type Opening,
} from "../disclosure.js";
import {
  contentWidthClass,
  defineSection,
  OPTIONAL_TEXT_FIELDS,
  smallLineField,
  TITLE_FIELD,
} from "../frame.js";
import type { RenderContext } from "../schema.js";
import { createFactsContext, starterItems } from "../section-items.js";
import {
  BodyText,
  ButtonLink,
  drawsButton,
  SectionHeader,
  SectionTitle,
  SmallLine,
} from "../typography.js";

const FAQ_LAYOUTS = ["accordion", "columns", "open"] as const;
type FaqLayout = (typeof FAQ_LAYOUTS)[number];

const TITLE_PLACES = ["above", "beside"] as const;

/** What an FAQ tells its questions: how to draw them. */
type FaqFacts = Opening & {
  /** To open, or open already. */
  readonly layout: FaqLayout;
  readonly look: DisclosureLook;
  readonly numbered: boolean;
};

const [FaqItems, useFaq] = createFactsContext<FaqFacts>({
  ...DEFAULT_OPENING,
  layout: "accordion",
  look: "boxes",
  numbered: false,
});

/** The Style tab's group for what sets how the questions look. */
const QUESTIONS_GROUP = {
  group: "style",
  optionGroup: { id: "questions", label: t("field.questions") },
} as const;

/** Whether there's room for the title beside the questions (#1607): a third of a wide section. */
const hasRoomBeside = (contentWidth: unknown) => contentWidth === "wide" || contentWidth === "full";

/** The list each layout and question style lays its questions out in, the slot's own element. */
function listClass(layout: FaqLayout, look: DisclosureLook): string {
  const columns = layout === "columns";
  if (look === "lines") {
    return `${columns ? "grid gap-x-8 md:grid-cols-2 " : ""}${disclosureLines(columns)}`;
  }
  if (columns) return "grid items-start gap-2 md:grid-cols-2 md:gap-4";
  return layout === "open" ? "space-y-8" : "space-y-2";
}

/**
 * Questions and answers, a section like the others (2.19): its own padding, its questions in a
 * readable column. As an accordion each question is a native `<details>` that opens, so it works
 * without JavaScript; in two columns, side by side on wider screens; or with every answer shown,
 * each question a heading (2.7b). Its questions can be divided by lines rather than in boxes
 * (#1606) and numbered (#1610), and on a wide screen its title, with its text and its button, can
 * be beside them (#1607).
 */
const faq = defineSection({
  label: t("section.faq"),
  icon: "message-circle-question-mark",
  name: "faq",
  category: t("category.questions"),
  variants: optionsOf("field.faqLayout.", FAQ_LAYOUTS).map((layout) => {
    if (layout.value === "open") {
      return { ...layout, hides: ["openFirst", "icon", "iconSide"] as const };
    }
    // Its questions already have the width.
    return layout.value === "columns" ? { ...layout, hides: ["titlePlace"] as const } : layout;
  }),
  fields: {
    title: TITLE_FIELD,
    // Off on a site saved before it had one, and on a new section (#1608).
    ...OPTIONAL_TEXT_FIELDS,
    items: { kind: "slot", label: t("field.questions"), allow: ["FaqItem"] },
    buttonLine: smallLineField(t("field.faqButtonLine"), t("field.faqButtonLine.help")),
    buttonLabel: { kind: "text", label: t("field.buttonLabel"), help: t("field.faqButton.help") },
    buttonLink: { kind: "link", label: t("field.buttonLink"), button: "buttonLabel" },
    titlePlace: {
      kind: "select",
      label: t("field.titlePlace"),
      help: t("field.titlePlace.help"),
      group: "style",
      options: optionsOf("field.titlePlace.", TITLE_PLACES),
      unavailable: ({ contentWidth }) =>
        hasRoomBeside(contentWidth) ? undefined : componentReason("field.titlePlace.unavailable"),
    },
    questionStyle: {
      kind: "select",
      label: t("field.questionStyle"),
      help: t("field.questionStyle.help"),
      ...QUESTIONS_GROUP,
      options: optionsOf("field.questionStyle.", DISCLOSURE_LOOKS),
    },
    numbered: {
      kind: "toggle",
      label: t("field.numberedQuestions"),
      help: t("field.numberedQuestions.help"),
      ...QUESTIONS_GROUP,
    },
    openFirst: {
      kind: "select",
      label: t("field.faqOpenFirst"),
      ...QUESTIONS_GROUP,
      options: optionsOf("field.faqOpenFirst.", OPEN_FIRST),
    },
    icon: { ...DISCLOSURE_ICON_FIELD, ...QUESTIONS_GROUP },
    iconSide: {
      kind: "select",
      label: t("field.disclosureIconSide"),
      ...QUESTIONS_GROUP,
      options: optionsOf("field.faqIconSide.", ICON_SIDES),
    },
  },
  // Its two columns were Wide before 3.21; format 10 keeps those saved then. Three sample questions
  // (#1012), so a new FAQ is edited rather than built.
  defaults: {
    title: t("starter.faqTitle"),
    showText: false,
    text: `<p>${t("starter.faqText")}</p>`,
    contentWidth: "narrow",
    items: starterItems(
      "FaqItem",
      "faq-item",
      (
        [
          ["starter.faqQuestion", "starter.faqAnswer"],
          ["starter.faqQuestion2", "starter.faqAnswer2"],
          ["starter.faqQuestion3", "starter.faqAnswer3"],
        ] as const
      ).map(([question, answer]) => ({
        question: t(question),
        answer: `<p>${t(answer)}</p>`,
      })),
    ),
  },
  render: ({ values, slots, context }) => {
    const Items = slots.items;
    const { variant: layout, questionStyle: look, numbered, showText } = values;
    const beside =
      values.titlePlace === "beside" && layout !== "columns" && hasRoomBeside(values.contentWidth);
    const header = (
      <SectionHeader
        title={values.title}
        text={values.text}
        showText={showText}
        bare={!showText && !beside}
      />
    );
    const items = (
      <FaqItems
        facts={{
          layout,
          look,
          numbered,
          openFirst: values.openFirst,
          icon: values.icon,
          iconSide: values.iconSide,
        }}
      >
        <Items
          className={`${listClass(layout, look)}${numbered ? " [counter-reset:question]" : ""}`}
        />
      </FaqItems>
    );
    const button = (
      <FaqButton
        line={values.buttonLine}
        label={values.buttonLabel}
        link={values.buttonLink}
        context={context}
      />
    );
    const width = `mx-auto ${contentWidthClass(values.contentWidth)}`;
    // The page has them in this order either way: the title, the questions, then the button. A long
    // word breaks rather than leave the title's narrow column.
    if (beside) {
      return (
        <div
          className={`${width} grid gap-8 wrap-anywhere lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:gap-x-12`}
        >
          {header}
          <div className="min-w-0 lg:col-span-2 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {items}
          </div>
          {button}
        </div>
      );
    }
    return (
      <div className={`${width} ${showText ? "space-y-8" : "space-y-4"}`}>
        {header}
        {items}
        {button}
      </div>
    );
  },
});

/**
 * The button under an FAQ's questions, for what they didn't answer (#1609), with its line over it.
 * Nothing while neither is drawn.
 */
function FaqButton({
  line,
  label,
  link,
  context,
}: {
  readonly line: string;
  readonly label: string;
  readonly link: unknown;
  readonly context: RenderContext;
}) {
  if (line.trim() === "" && !drawsButton(label, link, context)) return null;
  return (
    <div className="space-y-3">
      <SmallLine text={line} />
      <ButtonLink label={label} link={link} context={context} />
    </div>
  );
}

/**
 * A question with its number before it (#1610), which the page's CSS counts, so it's right however
 * the questions are moved. The number is in an element screen readers leave out, empty in the page.
 * It narrows the question, so a long word breaks rather than leave a phone's screen.
 */
function Numbered({ children }: { readonly children: ReactNode }) {
  const faded = useFaded();
  return (
    <span className="flex gap-3">
      <span
        aria-hidden="true"
        className={faded(
          "site-faq-number shrink-0 font-accent tabular-nums [counter-increment:question] before:content-[counter(question,decimal-leading-zero)]",
        )}
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </span>
  );
}

/** A question as its FAQ's layout draws it: one to open, or open already. */
function FaqItemView({
  question,
  answer,
}: {
  readonly question: ReactNode;
  readonly answer: ReactNode;
}) {
  const { layout, look, numbered, ...opening } = useFaq();
  const title = numbered ? <Numbered>{question}</Numbered> : question;
  if (layout === "open") {
    return (
      <div className={`site-faq-item${look === "lines" ? " py-6" : ""}`}>
        <SectionTitle size="small">{title}</SectionTitle>
        <BodyText className="mt-2">{answer}</BodyText>
      </div>
    );
  }
  return (
    <Disclosure className="site-faq-item" title={title} opening={opening} look={look}>
      {answer}
    </Disclosure>
  );
}

/** One question of an FAQ. */
const faqItem = defineComponent({
  label: t("element.faqItem"),
  icon: "message-circle",
  place: "child",
  // Its box, as `Disclosure` fills it: what its text is measured on (#3026). None between lines.
  ownSurface: [
    { draws: "none", whenParent: { questionStyle: "lines" } },
    { draws: { box: "base-100" }, whenParent: { variant: "accordion" } },
    { draws: { box: "base-100" }, whenParent: { variant: "columns" } },
  ],
  asksIfFirst: true,
  foldedField: "answer",
  fields: {
    question: { kind: "text", label: t("field.question"), inline: true },
    answer: { kind: "richtext", label: t("field.answer"), inline: true },
  },
  defaults: { question: t("starter.faqQuestion"), answer: `<p>${t("starter.faqAnswer")}</p>` },
  render: ({ values }) => <FaqItemView question={values.question} answer={values.answer} />,
});

/** The FAQ and its questions (2.7b). */
export const faqComponents: Readonly<Record<string, ComponentDef>> = {
  Faq: faq,
  FaqItem: faqItem,
};
