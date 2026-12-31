import { optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import { useMarkColour } from "../on-ground.js";
import { isEmptyText } from "../plain-text.js";
import { LARGE_QUOTE_CLASSES, QuotedBy, QuoteMark } from "../quote.js";
import { LEAD_TEXT_CLASSES, RUNNING_TEXT_CLASSES } from "../typography.js";

const QUOTE_STYLES = ["line", "mark"] as const;
type QuoteStyle = (typeof QUOTE_STYLES)[number];

/** The words' size and font, on the element's root, so its Appearance's text settings change them. */
const WORDS_CLASS = { line: LEAD_TEXT_CLASSES, mark: LARGE_QUOTE_CLASSES } as const;

/**
 * The quote inside its element's own Background, whose colour the line and the mark go by. It's as
 * wide as its words, so the line stays beside them wherever **Text alignment** puts them.
 */
function QuoteFigure({
  style,
  quote,
  name,
  source,
}: {
  readonly style: QuoteStyle;
  readonly quote: ReactNode;
  readonly name: ReactNode;
  readonly source: ReactNode;
}) {
  const mark = useMarkColour();
  const [by, from] = [name, source].map((text) => (isEmptyText(text) ? undefined : text));
  return (
    <figure
      className={`inline-block max-w-full align-top wrap-anywhere${style === "line" ? ` border-s-4 ps-6 ${mark("border-primary")}` : ""}`}
    >
      {style === "mark" ? <QuoteMark className="mb-4 inline-block" /> : null}
      <blockquote className={RUNNING_TEXT_CLASSES}>{quote}</blockquote>
      {by === undefined && from === undefined ? null : (
        // Its own size and font: the root's are the words'.
        <figcaption className="mt-4 font-sans text-base not-italic">
          <QuotedBy name={by} line={from} />
        </figcaption>
      )}
    </figure>
  );
}

/**
 * What somebody said (#1533, CP-4): the words, who said them and where they're from, edited on the
 * canvas, with a line at the side or under a large quotation mark. For what several customers say,
 * there's the Testimonials section.
 */
const quote = defineComponent({
  label: t("element.quote"),
  icon: "quote",
  category: t("category.text"),
  fields: {
    quote: {
      kind: "richtext",
      label: t("field.quote"),
      help: t("field.quote.help"),
      inline: true,
    },
    name: { kind: "text", label: t("field.quoteName"), inline: true },
    source: {
      kind: "text",
      label: t("field.quoteSource"),
      help: t("field.quoteSource.help"),
      inline: true,
    },
    style: {
      kind: "select",
      label: t("field.quoteStyle"),
      options: optionsOf("field.quoteStyle.", QUOTE_STYLES),
    },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: {
    quote: `<p>${t("starter.quoteText")}</p>`,
    name: t("starter.quoteName"),
    source: "",
    style: "line",
  },
  saidBy: { fields: ["quote", "name", "source"] },
  behaviours: entranceBehaviours,
  // Its large words are measured as body text too: the name under them is.
  textStyle: () => "body",
  render: ({ values }) => (
    <div
      className={`site-quote ${WORDS_CLASS[values.style]}${marginClasses(values.margin)}${entranceClasses(values)}`}
      {...entranceAttributes(values)}
    >
      <QuoteFigure
        style={values.style}
        quote={values.quote}
        name={values.name}
        source={values.source}
      />
    </div>
  ),
});

/** The Quote family. */
export const quoteComponents: Readonly<Record<string, ComponentDef>> = {
  Quote: quote,
};
