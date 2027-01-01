import { optionsOf, t } from "@webforge/i18n/components";
import type { ComponentDef } from "../component-def.js";
import { contentWidthClass, defineSection } from "../frame.js";
import { LucideIcon } from "../icons.js";
import { MovingStrip, STRIP_DEFAULTS, STRIP_FIELDS } from "../moving-strip.js";
import { plainText } from "../plain-text.js";

/**
 * What can stand between two phrases, and its drawing, filled: a drawing and not a character, which
 * most fonts lack and some phones draw as an emoji.
 */
const SYMBOLS = {
  dot: { icon: "circle", size: "size-2" },
  star: { icon: "star", size: "size-5" },
  sparkle: { icon: "sparkle", size: "size-5" },
} as const;
const SYMBOL_NAMES = ["dot", "star", "sparkle"] as const;

/**
 * Scrolling text (#1573): a thin band of short phrases, a symbol between them, that runs across the
 * page by itself. The phrases are a list typed in the Edit panel, as the canvas stands still and a
 * visitor's page moves. One phrase runs too, over and over. Everything about the running, and the
 * button that stops it, is {@link MovingStrip}'s.
 */
const scrollingText = defineSection({
  label: t("section.scrollingText"),
  icon: "move-horizontal",
  name: "scrolling-text",
  category: t("category.basic"),
  // Phrases, no title: no Text controls for one.
  titled: false,
  fields: {
    phrases: {
      kind: "list",
      label: t("field.phrases"),
      help: t("field.phrases.help"),
      itemLabel: t("field.phrase"),
      fields: { text: { kind: "text", label: t("field.text") } },
      defaults: { text: t("starter.phraseOne") },
    },
    symbol: {
      kind: "select",
      label: t("field.phraseSymbol"),
      group: "style",
      options: optionsOf("field.phraseSymbol.", SYMBOL_NAMES),
    },
    ...STRIP_FIELDS,
  },
  defaults: {
    phrases: [
      { id: "phrase-1", text: t("starter.phraseOne") },
      { id: "phrase-2", text: t("starter.phraseTwo") },
      { id: "phrase-3", text: t("starter.phraseThree") },
    ],
    symbol: "dot",
    ...STRIP_DEFAULTS,
    colors: "inverse",
    contentWidth: "full",
    // Thin, and from edge to edge: its own small space inside, which Padding adds to.
    padding: { top: "none", right: "none", bottom: "none", left: "none" },
  },
  behaviours: ["strip"],
  textStyle: () => "h4",
  render: ({ values, context }) => {
    const phrases = values.phrases.flatMap(({ id, text }) => {
      const words = plainText(text);
      return words === undefined ? [] : [{ id, words }];
    });
    // Nothing to say, nothing on the site; on the canvas, a band to see and select.
    if (phrases.length === 0) {
      return context.emptyImage === undefined ? null : <div className="h-14" />;
    }
    // Standing still on a phone, each is often on a line of its own: its symbol keeps close to it.
    const { icon, size } = SYMBOLS[values.symbol];
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} py-3`}>
        <MovingStrip
          siteText={context.siteText}
          speed={values.speed}
          direction={values.direction}
          button="beside"
          ownDirection
        >
          <ul
            // biome-ignore lint/a11y/noRedundantRoles: Safari and VoiceOver drop a list's semantics once its markers are gone.
            role="list"
            className="flex list-none flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 font-heading text-h4 md:gap-x-12"
          >
            {phrases.map(({ id, words }) => (
              <li key={id} className="flex min-w-0 items-center gap-x-4 md:gap-x-12">
                <span className="min-w-0 wrap-anywhere">{words}</span>
                <span data-wf-strip-symbol="">
                  <LucideIcon name={icon} className={`${size} fill-current`} />
                </span>
              </li>
            ))}
          </ul>
        </MovingStrip>
      </div>
    );
  },
});

/** The Scrolling text family. */
export const scrollingTextComponents: Readonly<Record<string, ComponentDef>> = {
  ScrollingText: scrollingText,
};
