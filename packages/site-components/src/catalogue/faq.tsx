import { optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { Disclosure } from "../disclosure.js";
import { contentWidthClass, defineSection, TITLE_FIELD } from "../frame.js";
import { createItemsContext, starterItems } from "../section-items.js";
import { BodyText, SectionTitle } from "../typography.js";

const FAQ_LAYOUTS = ["accordion", "columns", "open"] as const;
type FaqLayout = (typeof FAQ_LAYOUTS)[number];

/** The layout of the FAQ a question is in, which draws it: to open, or open already. */
const [FaqItems, useFaqItems] = createItemsContext<FaqLayout>("accordion");

/**
 * Questions and answers, a section like the others (2.19): its own padding, its questions in a
 * readable column. As an accordion each question is a native `<details>` that opens, so it works
 * without JavaScript; in two columns, side by side on wider screens; or with every answer shown,
 * each question a heading (2.7b).
 */
const faq = defineSection({
  label: t("section.faq"),
  icon: "message-circle-question-mark",
  name: "faq",
  category: t("category.questions"),
  variants: optionsOf("field.faqLayout.", FAQ_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    items: { kind: "slot", label: t("field.questions"), allow: ["FaqItem"] },
  },
  // Its two columns were Wide before 3.21; format 10 keeps those saved then. Three sample questions
  // (#1012), so a new FAQ is edited rather than built.
  defaults: {
    title: t("starter.faqTitle"),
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
  render: ({ values, slots }) => {
    const Items = slots.items;
    const layout = values.variant;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-4`}>
        <SectionTitle>{values.title}</SectionTitle>
        <FaqItems layout={layout}>
          {layout === "columns" ? (
            <Items className="grid items-start gap-2 md:grid-cols-2 md:gap-4" />
          ) : (
            <div className={layout === "open" ? "space-y-8" : "space-y-2"}>
              <Items />
            </div>
          )}
        </FaqItems>
      </div>
    );
  },
});

/** A question as its FAQ's layout draws it: one to open, or open already. */
function FaqItemView({
  question,
  answer,
}: {
  readonly question: ReactNode;
  readonly answer: ReactNode;
}) {
  const { layout } = useFaqItems();
  if (layout === "open") {
    return (
      <div className="site-faq-item">
        <SectionTitle size="small">{question}</SectionTitle>
        <BodyText className="mt-2">{answer}</BodyText>
      </div>
    );
  }
  return (
    <Disclosure className="site-faq-item" title={question}>
      {answer}
    </Disclosure>
  );
}

/** One question of an FAQ. */
const faqItem = defineComponent({
  label: t("element.faqItem"),
  icon: "message-circle",
  place: "child",
  // Its box, as `Disclosure` fills it: what its text is measured on (#3026).
  ownSurface: [
    { draws: { box: "base-100" }, whenParent: { variant: "accordion" } },
    { draws: { box: "base-100" }, whenParent: { variant: "columns" } },
  ],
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
