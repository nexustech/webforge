import { optionsOf, t } from "@webforge/i18n/components";
import { hasLink, INVERSE_THEME, RING_CLASS } from "@webforge/model";
import type { ReactNode } from "react";
import { boundString, boundText } from "../bindings.js";
import { TextAroundIs } from "../box-text.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { CONTENT_WIDTH_FIELD, type ContentWidth, contentWidthClass } from "../frame.js";
import { onDarkGround } from "../joined-header.js";
import { LOGO_HEIGHTS, LOGO_SIZES } from "../logo-sizes.js";
import { Picture } from "../picture.js";
import type { JoinedHeader, RenderContext, ResolvedImage } from "../schema.js";
import { ButtonLink } from "../typography.js";
import { HeaderNavigation } from "./header-navigation.js";

const HEADER_LAYOUTS = ["left", "centred", "split"] as const;
type HeaderLayout = (typeof HEADER_LAYOUTS)[number];
const SCROLL_STYLES = ["shadow", "shrink", "solid", "hide", "none"] as const;
type ScrollStyle = (typeof SCROLL_STYLES)[number];
const LOGO_PLACES = ["instead", "beside"] as const;

/**
 * A sticky header's classes for its scroll style (F-DS-6), applied once the page has scrolled 80 px
 * (`data-scrolled`, set by `webforge.js`'s "sticky" behaviour). *Hide when scrolling down* (HH-7)
 * slides up out of view while "header-hide" says so (`data-hidden`), and back on the way up; for
 * visitors who ask for less motion it goes and comes back without sliding.
 */
const STICKY_CLASSES: Readonly<Record<ScrollStyle, string>> = {
  shadow: "sticky top-0 bg-base-100 shadow-none transition-shadow data-scrolled:shadow-md",
  shrink:
    "sticky top-0 bg-base-100 shadow-sm transition-[min-height,padding] data-scrolled:min-h-12 data-scrolled:py-1",
  solid:
    "sticky top-0 bg-base-100/80 shadow-sm backdrop-blur transition-colors data-scrolled:bg-base-100",
  hide: "sticky top-0 bg-base-100 shadow-sm transition-transform duration-300 motion-reduce:transition-none data-hidden:-translate-y-full data-hidden:shadow-none",
  none: "sticky top-0 bg-base-100 shadow-sm",
};

/**
 * The scroll padding a sticky header gives the page, so anchor targets aren't hidden under it
 * without the script either: at least its height in each layout (the script then follows its real
 * height). The centred layout is taller on wide screens, its menu below the name.
 */
const STICKY_OFFSET: Readonly<Record<(typeof HEADER_LAYOUTS)[number], string>> = {
  left: "[:root:has(&)]:scroll-pt-20",
  centred: "[:root:has(&)]:scroll-pt-20 md:[:root:has(&)]:scroll-pt-32",
  split: "[:root:has(&)]:scroll-pt-20",
};

/** Each layout's own classes: where the site name, the navigation and the button go. */
const HEADER_CLASSES: Readonly<Record<(typeof HEADER_LAYOUTS)[number], string>> = {
  left: "navbar gap-2 px-4",
  centred: "flex items-center justify-between gap-2 px-4 py-3 md:flex-col md:justify-center",
  split: "navbar gap-2 px-4",
};

/**
 * The same on the bar inside a Header whose content width is capped (HF-10): the `<header>` around
 * it has the padding, so the bar's edges line up with a section's content at the same width.
 */
const HEADER_BAR_CLASSES: Readonly<Record<(typeof HEADER_LAYOUTS)[number], string>> = {
  left: "navbar gap-2 px-0",
  centred: "flex items-center justify-between gap-2 py-3 md:flex-col md:justify-center",
  split: "navbar gap-2 px-0",
};

/**
 * A sticky header's *Shrink* style at a capped content width (HF-10): the `<header>` keeps its
 * place, background and shadow, and the bar inside it, which holds its height, shrinks once the
 * page has scrolled. `data-scrolled` stays on the `<header>`, a `group` the bar's variants follow.
 */
const SHRINK_HEADER = "group sticky top-0 bg-base-100 shadow-sm";
const SHRINK_BAR =
  "transition-[min-height,padding] group-data-scrolled:min-h-12 group-data-scrolled:py-1";

/** The Header's backgrounds (HH-1): a band of its own, or the first section's picture or colour. */
const HEADER_BACKGROUNDS = ["own", "section"] as const;

/**
 * The scroll styles a joined Header offers (HH-1): *Shadow*, *Shrink* and *Hide when scrolling
 * down* (HH-7). It turns solid once scrolled anyway, so *Solid background* and *None* aren't
 * offered, and a Header saved with one draws as *Shadow*.
 */
const JOINED_SCROLL_STYLES = ["shadow", "shrink", "hide"] as const satisfies readonly ScrollStyle[];
type JoinedScrollStyle = (typeof JOINED_SCROLL_STYLES)[number];

/**
 * A Header joined to the page's first section (HH-1): no band of its own, and its height taken off
 * below it, so the section starts behind it. Its text takes the section's colours (`joined.text`,
 * and its reversed ones as its `data-theme`) until it has scrolled, when it has the page's.
 */
const JOINED_CLASSES = "-mb-(--wf-header-h) bg-transparent data-scrolled:text-base-content!";

/**
 * A joined Header's height until the page's script measures it (`joined.js`), by layout: where it
 * sits over the first section, and the room the section makes for it. The centred layout is taller
 * on wide screens, its menu below the name.
 */
const JOINED_HEIGHT: Readonly<Record<(typeof HEADER_LAYOUTS)[number], string>> = {
  left: "[:root:has(&)]:[--wf-header-h:4rem]",
  centred: "[:root:has(&)]:[--wf-header-h:4rem] md:[:root:has(&)]:[--wf-header-h:5.8125rem]",
  split: "[:root:has(&)]:[--wf-header-h:4rem]",
};

/**
 * A joined Header that stays at the top (HH-1): see-through over the section at first, solid in the
 * page's colours once the page has scrolled 80 px. Without the script nothing marks the scroll, so
 * it doesn't stay: it scrolls away with the section.
 */
const JOINED_STICKY_CLASSES: Readonly<Record<JoinedScrollStyle, string>> = {
  shadow:
    "sticky top-0 shadow-none transition-[background-color,box-shadow] data-scrolled:bg-base-100 data-scrolled:shadow-md noscript:relative",
  shrink:
    "sticky top-0 transition-[background-color,min-height,padding] data-scrolled:bg-base-100 data-scrolled:shadow-sm data-scrolled:min-h-12 data-scrolled:py-1 noscript:relative",
  // Out of view on the way down (HH-7), solid when it comes back on the way up.
  hide: "sticky top-0 transition-[background-color,box-shadow,transform] duration-300 motion-reduce:transition-none data-scrolled:bg-base-100 data-scrolled:shadow-sm data-hidden:-translate-y-full data-hidden:shadow-none noscript:relative",
};

/** {@link SHRINK_HEADER} for a joined Header (HH-1): the bar inside it shrinks, as there. */
const JOINED_SHRINK_HEADER =
  "group sticky top-0 transition-colors data-scrolled:bg-base-100 data-scrolled:shadow-sm noscript:relative";

/**
 * The shared Header (C5): the site name or its logo (HF-1), and the navigation, from the site's
 * menu (F-ED-17), in one of three layouts: the name left and the menu right, everything centred
 * with the menu below, or split with the menu's last link as a button on the right (2.6). It can
 * stay at the top while the page scrolls, changing its style once it has (F-DS-6).
 */
const header = defineComponent({
  label: t("layout.header"),
  icon: "panel-top",
  place: "layout",
  variants: optionsOf("field.headerLayout.", HEADER_LAYOUTS),
  fields: {
    siteName: {
      kind: "text",
      label: t("field.siteName"),
      inline: true,
      bindable: ["general.name", "contact.businessName"],
      help: t("field.siteName.help"),
    },
    // The logo in Site Settings (HF-1, 5.37): offered once the site has one.
    logoPlace: {
      kind: "select",
      label: t("field.logoPlace"),
      options: optionsOf("field.logoPlace.", LOGO_PLACES),
      shownWhen: (_values, site) => site.hasLogo === true,
    },
    logoSize: {
      kind: "select",
      label: t("field.logoSize"),
      options: optionsOf("field.logoSize.", LOGO_SIZES),
      shownWhen: (_values, site) => site.hasLogo === true,
    },
    // The Header's own button (HF-2, 5.38), in any layout.
    button: { kind: "toggle", label: t("field.headerButton"), help: t("field.headerButton.help") },
    buttonLabel: {
      kind: "text",
      label: t("field.buttonLabel"),
    },
    buttonLink: {
      kind: "link",
      label: t("field.buttonLink"),
      button: "buttonLabel",
    },
    contentWidth: CONTENT_WIDTH_FIELD,
    // On every page, on its first section's picture or colour (HH-1), or a band of its own.
    background: {
      kind: "select",
      label: t("field.headerBackground"),
      help: t("field.headerBackground.help"),
      options: optionsOf("field.headerBackground.", HEADER_BACKGROUNDS),
    },
    sticky: { kind: "toggle", label: t("field.sticky") },
    scrollStyle: {
      kind: "select",
      label: t("field.scrollStyle"),
      options: optionsOf("field.scrollStyle.", SCROLL_STYLES),
      offered: (values) => (values.background === "section" ? JOINED_SCROLL_STYLES : undefined),
    },
    // The section in view (5.10b, GA10-1): the export leaves "section-spy" out when it's off
    // (`highlightsSectionInView`). Offered only while the menu links to a section.
    sectionHighlight: {
      kind: "toggle",
      label: t("field.sectionHighlight"),
      help: t("field.sectionHighlight.help"),
      shownWhen: (_values, site) => site.menuLinksToSections,
    },
  },
  // As data, so Site Check passes over a button that is switched off, as the export does.
  hidesWhen: {
    buttonLabel: { unless: { button: true } },
    buttonLink: { unless: { button: true } },
  },
  defaults: {
    siteName: t("site.untitledName"),
    logoPlace: "instead",
    logoSize: "medium",
    button: false,
    buttonLabel: t("starter.headerButton"),
    // Full, as it was before it had a content width (HF-10); the templates start at Wide.
    contentWidth: "full",
    // Its own band, as before HH-1; the templates that open with a picture start joined.
    background: "own",
    sticky: false,
    scrollStyle: "shadow",
    sectionHighlight: true,
  },
  // Hiding on the way down (HH-7), and joining the first section (HH-1), are behaviours of their
  // own, so other Headers' exports don't change.
  behaviours: (values) => [
    "menu",
    ...(values.sticky ? (["sticky"] as const) : []),
    ...(values.sticky && values.scrollStyle === "hide" ? (["header-hide"] as const) : []),
    ...(values.background === "section" ? (["joined"] as const) : []),
  ],
  render: ({ values, context }) => {
    const layout = values.variant;
    const items = context.navigation;
    const { button, menuButton } = headerButton(values, context);
    // At Full, drawn as it was before it had a content width (HF-10): the `<header>` is the bar.
    const width: ContentWidth = values.contentWidth;
    const capped = width !== "full";
    // On this page's first section (HH-1), where the page has one.
    const joined = values.background === "section" ? context.joinedHeader : undefined;
    // Over a first section that fills the window (HH-4), its band's height, which the section leaves
    // room for: the same estimate, measured by the same script, as a joined Header's.
    const above = joined === undefined && context.belowHeader !== undefined;
    const look =
      joined === undefined
        ? above
          ? `${ownLook(values, layout, capped)} ${JOINED_HEIGHT[layout]}`
          : ownLook(values, layout, capped)
        : [joinedLook(values, layout, capped), JOINED_CLASSES, JOINED_HEIGHT[layout], joined.text]
            .filter((part) => part !== "")
            .join(" ");
    const shrinks = values.sticky && scrollStyleOf(values, joined !== undefined) === "shrink";
    // The logo in Site Settings (HF-1), in place of the name or beside it; the name, while there's
    // no logo or its picture is gone from Media.
    const logos = logosOf(context, joined, values.sticky);
    const beside = values.logoPlace === "beside";
    const named = boundString(values, "siteName", context).trim();
    const picture = (image: ResolvedImage, pictureClassName?: string) => (
      <Picture
        image={image}
        // In its place, the logo is the name; beside it, the name says it already. Both pictures
        // of a Header that swaps them say so: the one hidden is hidden from screen readers too.
        alt={beside ? "" : named || context.siteText("siteText.logo")}
        sizes="320px"
        inView
        className={`${LOGO_HEIGHTS[values.logoSize]} w-auto max-w-48 object-contain md:max-w-64`}
        {...(pictureClassName === undefined ? {} : { pictureClassName })}
      />
    );
    const name = (
      <a
        className={`font-heading text-xl font-bold${logos === null ? "" : ` flex items-center gap-2 ${RING_CLASS}`}`}
        href={context.link("index")}
      >
        {logos === null ? null : logos.scrolled === undefined ? (
          picture(logos.top)
        ) : (
          <>
            {picture(logos.top, SWAPPED_LOGO.top)}
            {picture(logos.scrolled, SWAPPED_LOGO.scrolled)}
          </>
        )}
        {logos === null || beside ? boundText(values, "siteName", context) : null}
      </a>
    );
    const links = (
      <>
        {layout === "centred" ? (
          name
        ) : layout === "split" ? (
          <div className="flex-1 md:flex-none">{name}</div>
        ) : (
          <div className="flex-1">{name}</div>
        )}
        <HeaderNavigation
          items={items}
          menuButton={menuButton}
          menuOpen={context.previews?.mobileMenu === true}
          joined={joined !== undefined}
          siteText={context.siteText}
          {...(layout === "left" ? {} : { className: "md:flex md:flex-1 md:justify-center" })}
        />
        {button}
      </>
    );
    // Its buttons are on the section it's joined to (#2979), until it's scrolled.
    const bar =
      joined === undefined ? links : <TextAroundIs around={joined.around}>{links}</TextAroundIs>;
    const sticky = {
      // "header-hide" finds a Header that hides on the way down (HH-7) by its value.
      ...(values.sticky ? { "data-wf-sticky": values.scrollStyle === "hide" ? "hide" : "" } : {}),
      // Its height measured, and its reversed colours taken off once scrolled (`joined.js`).
      ...(joined === undefined ? {} : { "data-wf-joined": "" }),
      // Its height measured for the section below that fills the window (HH-4, `joined.js`).
      ...(above ? { "data-wf-height": "" } : {}),
      ...(joined?.inverse === true ? { "data-theme": INVERSE_THEME } : {}),
    };
    if (!capped) {
      return (
        <header
          className={`site-header relative z-30 ${HEADER_CLASSES[layout]} ${look}`}
          {...sticky}
        >
          {bar}
        </header>
      );
    }
    // Capped (HF-10): the `<header>` spans the page, with its background, scroll style and the
    // phone menu, placed against it; the bar inside it is no wider than a section at that width.
    return (
      <header className={`site-header relative z-30 px-4 ${look}`} {...sticky}>
        <div
          className={`site-header-bar mx-auto w-full ${contentWidthClass(width)} ${HEADER_BAR_CLASSES[layout]}${shrinks ? ` ${SHRINK_BAR}` : ""}`}
        >
          {bar}
        </div>
      </header>
    );
  },
});

/**
 * A joined Header's two logos (HH-2) where it changes from a dark ground to a light one as the page
 * scrolls, or back: the one for the top of the page until the page marks it scrolled (`sticky.js`),
 * then the other. Without the script it never scrolls, so the first stays.
 */
const SWAPPED_LOGO = {
  top: "in-data-scrolled:hidden",
  scrolled: "hidden in-data-scrolled:block",
} as const;

/**
 * The Header's logo (HF-1), or Site Settings' logo for dark backgrounds (HH-2) where it sits on a
 * dark colour: at the top of the page (`top`), and, for a joined Header that stays at the top, once
 * scrolled, when it's on the page's own colour (`scrolled`, where that differs). `null` without a
 * logo, or with its picture gone from Media; the logo where the one for dark backgrounds is gone.
 */
function logosOf(
  context: RenderContext,
  joined: JoinedHeader | undefined,
  sticky: boolean,
): { readonly top: ResolvedImage; readonly scrolled?: ResolvedImage } | null {
  const logo = context.logo === undefined ? null : context.image(context.logo);
  if (logo === null) return null;
  const onDark = context.logoOnDark === undefined ? null : context.image(context.logoOnDark);
  if (onDark === null) return { top: logo };
  const pageDark = onDarkGround(["base-100"], false, context.darkGrounds);
  const topDark =
    joined === undefined
      ? pageDark
      : onDarkGround(joined.grounds, joined.inverse, context.darkGrounds);
  const top = topDark ? onDark : logo;
  // Once scrolled, a joined Header that stays at the top is on the page's own colours.
  if (joined === undefined || !sticky || topDark === pageDark) return { top };
  return { top, scrolled: pageDark ? onDark : logo };
}

/** Whether `style` is one a joined Header offers (HH-1). */
const offeredJoined = (style: ScrollStyle): style is JoinedScrollStyle =>
  (JOINED_SCROLL_STYLES as readonly ScrollStyle[]).includes(style);

/** The scroll style a Header draws with: a joined one's not offered draws as *Shadow* (HH-1). */
function scrollStyleOf(
  values: { readonly scrollStyle: ScrollStyle },
  joined: boolean,
): ScrollStyle {
  return joined && !offeredJoined(values.scrollStyle) ? "shadow" : values.scrollStyle;
}

/** What a Header's look depends on: whether it stays at the top, and how it changes then. */
type LookValues = { readonly sticky: boolean; readonly scrollStyle: ScrollStyle };

/** A Header's classes with a band of its own: its scroll style, if it stays at the top (F-DS-6). */
function ownLook(values: LookValues, layout: HeaderLayout, capped: boolean): string {
  if (!values.sticky) return "bg-base-100 shadow-sm";
  const shrinks = values.scrollStyle === "shrink";
  return `${capped && shrinks ? SHRINK_HEADER : STICKY_CLASSES[values.scrollStyle]} ${STICKY_OFFSET[layout]}`;
}

/** A joined Header's classes for its scroll style, if it stays at the top (HH-1). */
function joinedLook(values: LookValues, layout: HeaderLayout, capped: boolean): string {
  if (!values.sticky) return "";
  const style = scrollStyleOf(values, true);
  const classes = offeredJoined(style)
    ? JOINED_STICKY_CLASSES[style]
    : JOINED_STICKY_CLASSES.shadow;
  return `${capped && style === "shrink" ? JOINED_SHRINK_HEADER : classes} ${STICKY_OFFSET[layout]}`;
}

/**
 * The Header's own button (HF-2): on the right on wide screens, and last in the phone menu. Without
 * its link the canvas greys it out with its hint, and the export leaves it out.
 */
function headerButton(
  values: { readonly button: boolean; readonly buttonLabel: string; readonly buttonLink: unknown },
  context: RenderContext,
): { button: ReactNode; menuButton: ReactNode } {
  const label = values.buttonLabel.trim();
  if (!values.button || label === "") return { button: null, menuButton: null };
  const button = (
    <ButtonLink
      label={label}
      link={values.buttonLink}
      context={context}
      className="hidden md:inline-flex"
      place="header"
    />
  );
  if (!hasLink(values.buttonLink)) return { button, menuButton: null };
  return {
    button,
    menuButton: (
      <li>
        <ButtonLink
          label={label}
          link={values.buttonLink}
          context={context}
          kind="primarySmall"
          place="box"
        />
      </li>
    ),
  };
}

/** The shared Header (C5), on every page and never added to one. */
export const headerComponents: Readonly<Record<string, ComponentDef>> = {
  Header: header,
};
