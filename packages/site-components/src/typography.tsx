import { hasLink, TICKS_CLASS } from "@webforge/model";
import { createContext, type ReactNode, useContext } from "react";
import { linkAttributes } from "./bindings.js";
import { type ButtonPlace, useMarkColour, useOnGround } from "./on-ground.js";
import type { RenderContext } from "./schema.js";

/**
 * The one source of the catalogue's title, body-text and button classes (2.19), where 2.3's type
 * scale lands. A test checks the catalogue's HTML uses no others, so a component draws its titles
 * with {@link SectionTitle}, its text with {@link BodyText} and its buttons with
 * {@link ButtonLink} or {@link BUTTON_CLASSES}, and never writes them out.
 */

/**
 * Title sizes: a page's (a Hero's, a large Heading), a section's, and a small one, in the theme's
 * heading font at its type scale's h1, h2 and h3 (size, weight and line height, #419). The theme
 * sets the page title a size smaller on phones.
 */
export const TITLE_CLASSES = {
  page: "font-heading text-h1",
  section: "font-heading text-h2",
  small: "font-heading text-h3",
} as const;

/**
 * The Text classes of the section a title is in (2.22, ST-1): a section's Appearance styles its
 * title, the page's or the section's, never a small one. `defineSection` provides them, and every
 * element resets them for what it holds, so they reach no title but the section's own.
 */
export const SectionTitleAppearance = createContext("");

/**
 * The subtitle classes of the section a lead is in (3.13b): its Title group's subtitle controls,
 * which {@link SectionLead} takes. `defineSection` provides them, as it does the title's.
 */
export const SectionSubtitleAppearance = createContext("");

/**
 * Whether the section a title is in writes the page's main heading with its title (#1173): the
 * first section with a title, on a page with none of its own. `defineSection` provides it, and
 * every element resets it for what it holds, as it does {@link SectionTitleAppearance}.
 */
export const PageHeadingHere = createContext(false);

/**
 * What small text sits on, for {@link SmallLine} (#1640): one of the page's `surface`s; a `band` in
 * a theme colour (a Call to action's banner), where the main colour can't be read; `other`, whose
 * colours can't be known or leave no room to fade: a picture, a background of the person's own, a
 * card in one of the brand colours (#1641); or `chosen`, anything in a section whose Text colour the
 * person chose, which a plain card in it keeps (`cardColours`) and nothing fades. `defineSection`
 * says it for a section.
 */
export type TextGround = "surface" | "band" | "other" | "chosen";
export const TextGroundContext = createContext<TextGround>("surface");

/** The heading level of each title size: a page has one h1. */
const TITLE_TAG = { page: "h1", section: "h2", small: "h3" } as const;

/**
 * A title of `size` (a section's unless said), at its heading level. A section's title is the
 * page's `<h1>` where {@link PageHeadingHere} says so, in a section title's look all the same, and
 * its small titles are then `<h2>`, the next level down, in a small title's look (#1922). `level`
 * sets the level where the place decides it, not the size: a Footer column's title is an `<h2>`.
 */
export function SectionTitle({
  children,
  size = "section",
  level,
}: {
  readonly children: ReactNode;
  readonly size?: keyof typeof TITLE_CLASSES;
  readonly level?: "h2";
}) {
  const promoted = useContext(PageHeadingHere);
  const Tag =
    level ??
    (promoted && size === "section" ? "h1" : promoted && size === "small" ? "h2" : TITLE_TAG[size]);
  const appearance = useContext(SectionTitleAppearance);
  const own = size === "small" || appearance === "" ? "" : ` ${appearance}`;
  return <Tag className={`${TITLE_CLASSES[size]}${own}`}>{children}</Tag>;
}

/**
 * Bullets or numbers, an indent and space around them, for the lists rich text holds (#388):
 * Tailwind's base styles take them away. They style lists inside the element they're on, never
 * that element itself, so the List element, whose own <ul> carries the body-text classes, keeps
 * its own markers.
 */
export const RICH_TEXT_LIST_CLASSES =
  "[&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6";

/**
 * Links in running text, underlined as the theme says (#423): always, or only on hover and
 * keyboard focus, in the main colour then, so they stand apart from the text (WCAG 1.4.1); always
 * where no theme says (Storybook's own themes). Never a button drawn as a link, which has its own.
 */
const LINK_CLASSES =
  "[&_a:not(.btn)]:[text-decoration-line:var(--wf-link-decoration,underline)] [&_a:not(.btn):hover]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&_a:not(.btn):focus-visible]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&_a:not(.btn)]:[color:var(--wf-link-color,currentColor)]";

/**
 * A section's lead, the line under its title (a Hero's, a Call to action's), at the body size with
 * the section's subtitle look (3.13b); `className` places it ("py-6").
 */
export function SectionLead({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) {
  const look = useContext(SectionSubtitleAppearance);
  return (
    <p className={`${className} ${LEAD_TEXT_CLASSES}${look === "" ? "" : ` ${look}`}`}>
      {children}
    </p>
  );
}

/**
 * What rich text needs at any size: links underlined as the theme says, space between paragraphs,
 * its lists marked. {@link BODY_TEXT_CLASSES} has the size too; a Quote's words take it from the
 * element round them.
 */
export const RUNNING_TEXT_CLASSES = `${LINK_CLASSES} [&_p+p]:mt-4 ${RICH_TEXT_LIST_CLASSES}`;

/** Running text at the type scale's body size (#419). */
export const BODY_TEXT_CLASSES = `text-body ${RUNNING_TEXT_CLASSES}`;

/**
 * A lead: the line under a page's or a section's title (a Hero's, a Call to action's, a
 * carousel's), at the type scale's body size, so a theme's body text reaches the top of a page.
 * Placing classes come before it ("py-6 text-body").
 */
export const LEAD_TEXT_CLASSES = "text-body";

/** Running text, in a `<div>` that holds its paragraphs; `className` places it ("mt-4"). */
export function BodyText({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={className === undefined ? BODY_TEXT_CLASSES : `${className} ${BODY_TEXT_CLASSES}`}
    >
      {children}
    </div>
  );
}

/**
 * A section's intro, the running text under its title (a Features', a Pricing's…), as
 * {@link BodyText} with the section's subtitle look (3.13b); `className` places it ("mt-4").
 */
export function SectionIntro({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) {
  const look = useContext(SectionSubtitleAppearance);
  return (
    <BodyText className={look === "" ? className : `${className} ${look}`}>{children}</BodyText>
  );
}

/** Each look of a {@link SmallLine}, on each ground: faded, or in the main colour, where it reads. */
const SMALL_LINE_CLASSES = {
  note: {
    surface: "text-small opacity-80",
    band: "text-small opacity-80",
    other: "text-small",
    chosen: "text-small",
  },
  eyebrow: {
    surface: "wf-eyebrow font-accent text-small text-primary",
    band: "wf-eyebrow font-accent text-small",
    other: "wf-eyebrow font-accent text-small",
    chosen: "wf-eyebrow font-accent text-small",
  },
} as const satisfies Readonly<Record<string, Readonly<Record<TextGround, string>>>>;

/**
 * One small line of plain text in a section or a card (#1640), its field a `smallLineField`: a
 * `note`, under a button or a row of plans, or an `eyebrow`, over a title. A paragraph, never a
 * heading, aligned as what it's in; `className` places it ("mt-4"). It draws nothing when it's
 * empty. A note is faded, and an eyebrow in the main colour, only on a {@link TextGround} where
 * every theme's can then be read; elsewhere each is in the colour of the text around it.
 *
 * The fade is `opacity`, as a stat's label has it, which would fade a link and its focus ring too:
 * the line is plain text, so it holds neither.
 *
 * A theme whose headings are in capitals draws an eyebrow in them too (`wf-eyebrow`, #1586), by CSS
 * alone, so the text itself stays as it was typed.
 */
export function SmallLine({
  text,
  look = "note",
  className,
  id,
}: {
  /** The field's value: none for a section stored before it had the field. */
  readonly text: string | undefined;
  readonly look?: keyof typeof SMALL_LINE_CLASSES;
  readonly className?: string | undefined;
  /** For what the line describes to name it by (`aria-describedby`): unique on the page. */
  readonly id?: string | undefined;
}) {
  const ground = useContext(TextGroundContext);
  const line = text?.trim() ?? "";
  if (line === "") return null;
  const classes = SMALL_LINE_CLASSES[look][ground];
  return (
    <p id={id} className={className === undefined ? classes : `${className} ${classes}`}>
      {line}
    </p>
  );
}

/**
 * The colour of a small mark in running content (#1589, #1593), as classes for an `icon` and for
 * text whose lists have `ticks`: the main colour on one of the page's surfaces, and the text's own
 * on anything else ({@link useMarkColour}). `inBox` is for a mark in a box its component fills with
 * a surface of the page, whatever is around the box.
 */
export function useMark(inBox = false): { readonly icon: string; readonly ticks: string } {
  const mark = useMarkColour(inBox);
  return {
    icon: mark("text-primary"),
    ticks: `${TICKS_CLASS} ${mark("[--wf-tick:var(--color-primary)]")}`,
  };
}

/** Where a {@link SectionHeader} puts its title and intro: the wrapper's classes. */
const HEADER_CLASSES = {
  /** Flush with the start of its column, as beside a picture or a form. */
  start: undefined,
  /** Centred across its column. */
  centre: "text-center",
  /** Centred, and kept to a readable width above a grid of cards. */
  narrow: "mx-auto max-w-3xl text-center",
} as const;

/** How a {@link SectionHeader} sits: in a wrapper aligned as said, or bare in its parent's. */
type SectionHeaderPlace =
  | { readonly align?: keyof typeof HEADER_CLASSES; readonly bare?: false }
  | { readonly align?: never; readonly bare: true };

/**
 * A section's header (#1997): its title and its intro under it, in one wrapper aligned `start`
 * (the default), `centre` or `narrow`; `bare` draws them without a wrapper, in a column of the
 * section's own (the Text section's). A section with a title alone draws `SectionTitle`. An intro
 * whose text is missing (a section stored without one) is still drawn, empty, as the canvas draws
 * it, so the export and the canvas keep the same space under the title. With `showText` false, the
 * intro isn't drawn at all, on the canvas or in the export: a section whose text has a switch
 * (`OPTIONAL_TEXT_FIELDS`, #2966) gives it `values.showText === true`.
 */
export function SectionHeader({
  title,
  text,
  showText = true,
  ...place
}: {
  readonly title: ReactNode;
  readonly text: ReactNode;
  readonly showText?: boolean;
} & SectionHeaderPlace) {
  const header = (
    <>
      <SectionTitle>{title}</SectionTitle>
      {showText ? <SectionIntro className="mt-4">{text}</SectionIntro> : null}
    </>
  );
  if (place.bare === true) return header;
  return <div className={HEADER_CLASSES[place.align ?? "start"]}>{header}</div>;
}

/**
 * The catalogue's buttons: the main colour's at three sizes, and icon buttons (round, or square
 * for the Header's menu). Placing classes come after these ("btn btn-primary btn-lg mt-8"). The
 * main ones take the theme's button style (#423); `filled` is the main colour filled whatever the
 * theme says, for a Button set to Filled (`wf-filled` keeps the theme's style off it, PH2-14).
 */
export const BUTTON_CLASSES = {
  primary: "btn btn-primary",
  primarySmall: "btn btn-primary btn-sm",
  primaryLarge: "btn btn-primary btn-lg",
  filled: "btn btn-primary wf-filled",
  filledSmall: "btn btn-primary btn-sm wf-filled",
  filledLarge: "btn btn-primary btn-lg wf-filled",
  secondary: "btn btn-secondary",
  secondarySmall: "btn btn-secondary btn-sm",
  secondaryLarge: "btn btn-secondary btn-lg",
  outline: "btn btn-outline btn-primary",
  outlineSmall: "btn btn-outline btn-primary btn-sm",
  outlineLarge: "btn btn-outline btn-primary btn-lg",
  icon: "btn btn-circle btn-ghost",
  iconSmall: "btn btn-circle btn-sm btn-ghost",
  menu: "btn btn-square btn-ghost",
} as const;

/**
 * Whether a {@link ButtonLink} draws anything: with a label, and a link or, on the canvas, the hint
 * saying to add one.
 */
export const drawsButton = (label: string, link: unknown, context: RenderContext): boolean =>
  label !== "" && (hasLink(link) || (context.elementHint?.("buttonLink") ?? null) !== null);

/**
 * A link drawn as a button of `kind`, if it has a label; `className` places it ("mt-8"), and
 * `place` says where its component has it ({@link ButtonPlace}), so it can be read there. Without a
 * link it is left out of the export, never a link to `#` (#1256): on the canvas it is drawn
 * disabled, with a hint saying to add one. Site Check lists it.
 */
export function ButtonLink({
  label,
  link,
  context,
  kind = "primary",
  className,
  place,
}: {
  readonly label: string;
  /** A link field's value, resolved with the render context. */
  readonly link: unknown;
  readonly context: RenderContext;
  readonly kind?: "primary" | "primarySmall" | "primaryLarge" | "outline" | "outlineSmall";
  readonly className?: string;
  readonly place?: ButtonPlace;
}) {
  const onGround = useOnGround(place);
  if (!drawsButton(label, link, context)) return null;
  const classes = onGround(
    className === undefined ? BUTTON_CLASSES[kind] : `${BUTTON_CLASSES[kind]} ${className}`,
  );
  if (!hasLink(link)) {
    return (
      <>
        {/* Disabled, and said to be (2.15b), so it isn't taken for text to read at full contrast. */}
        <span className={`${classes} btn-disabled`} aria-disabled="true">
          {label}
        </span>
        <span className="mt-2 block">{context.elementHint?.("buttonLink")}</span>
      </>
    );
  }
  return (
    <a className={classes} {...linkAttributes(link, context)}>
      {label}
    </a>
  );
}
