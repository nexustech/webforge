import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { slugOf } from "../../slug.js";
import { exportPages, type FixtureSite, siteDir } from "./site.js";

/** The questions of each FAQ, the first left out of the site; the third has a long word. */
export const QUESTIONS = [
  "Not published yet?",
  "Are you open on Sundays?",
  "Gibt es eine Geschwindigkeitsbegrenzung?",
  "Is there parking?",
] as const;

/** The title beside its questions: a word wider than its column on a small laptop. */
export const BESIDE = "Geschwindigkeitsbegrenzungen";

const section = (
  type: "Faq" | "Accordion",
  title: string,
  props: Readonly<Record<string, unknown>>,
): NodeDoc =>
  testNode(type, slugOf(title), {
    title,
    openFirst: "first",
    items: QUESTIONS.map((words, index) =>
      testNode(type === "Faq" ? "FaqItem" : "AccordionItem", `${slugOf(title)}-${index}`, {
        ...(type === "Faq"
          ? { question: words, answer: "<p>Yes, every week.</p>" }
          : { title: words, text: "<p>Yes, every week.</p>" }),
        hidden: index === 0,
      }),
    ),
    ...props,
  });

const AROUND = {
  showText: true,
  text: "<p>What people ask us most.</p>",
  buttonLine: "Still have a question?",
  buttonLabel: "Get in touch",
  buttonLink: { kind: "url", href: "https://example.com/contact" },
};
const LINES = { questionStyle: "lines", numbered: true, icon: "plus" };

/** Two columns whose rows are both full: every question published. */
const FOUR = section("Faq", "Four in columns", {
  ...LINES,
  variant: "columns",
  contentWidth: "wide",
  items: QUESTIONS.map((question, index) =>
    testNode("FaqItem", `four-${index}`, { question, answer: "<p>Yes, every week.</p>" }),
  ),
});

const CONTENT: readonly NodeDoc[] = [
  section("Faq", "Boxes", { numbered: true }),
  section("Faq", "Icon before", { iconSide: "before" }),
  section("Faq", "Lines", { ...LINES, ...AROUND }),
  section("Faq", "Columns", { ...LINES, variant: "columns", contentWidth: "wide" }),
  FOUR,
  section("Faq", "Answers", { ...LINES, variant: "open" }),
  section("Faq", BESIDE, { ...LINES, ...AROUND, titlePlace: "beside", contentWidth: "wide" }),
  section("Faq", "Reversed", { ...LINES, ...AROUND, colors: "inverse" }),
  section("Faq", "Coloured", { ...LINES, ...AROUND, lookBackground: "primary" }),
  testNode("Section", "holder", {
    content: [
      section("Accordion", "One open", { oneOpen: true, icon: "plus", iconSide: "before" }),
    ],
  }),
];

/** A page of FAQs and an Accordion with their options (#1542, #1606 to #1610). */
export const FAQ_SITE: FixtureSite = {
  title: "export a page of FAQs with their options (#1542, #1606 to #1610)",
  dir: siteDir("faq"),
  build: (dir) => exportPages({ index: [...CONTENT] }, [], dir),
};
