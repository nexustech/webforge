import { optionsOf, t } from "@webforge/i18n/components";
import type { SiteText } from "@webforge/i18n/site-text";
import { isChildList, type NodeDoc, nodesIn } from "@webforge/model";
import type { ReactNode } from "react";
import { boundText } from "../bindings.js";
import { SectionBoxText } from "../box-text.js";
import { FooterColumnContext } from "../column-form.js";
import type { ComponentDef, ComponentLibrary } from "../component-def.js";
import { defineComponent } from "../define.js";
import { CONTENT_WIDTH_FIELD, type ContentWidth, contentWidthClass } from "../frame.js";
import { FOOTER_COLUMN } from "../hidden-fields.js";
import { leftOutBy } from "../left-out.js";
import type { NavItem, NavLink, RenderContext } from "../schema.js";
import { isShown } from "../shown-header.js";
import { givenText, onEveryDevice } from "../text-around.js";
import { NavAnchor } from "./header-navigation.js";

export const FOOTER_LAYOUTS = ["centred", "columns"] as const;

/**
 * The most columns of elements a Footer has (HF-4, 5.39): three. Its text was a fourth beside them
 * in *Columns*; it's in the bottom line under them now (HF-5).
 */
export const MAX_FOOTER_COLUMNS = 3;

/**
 * What a Footer column takes (HF-4, 5.39): a title, text, a list, the site's social links, a
 * picture, the menu's links, and the business's contact details or a newsletter signup in their
 * column forms.
 */
const FOOTER_COLUMN_TYPES = [
  "Heading",
  "Text",
  "List",
  "SocialLinks",
  "Image",
  "MenuLinks",
  "ContactDetails",
  "Newsletter",
] as const;

/** The links of the site's menu, dropdowns' too, for the Footer's columns. */
const linksOf = (items: readonly NavItem[]): NavLink[] =>
  items.flatMap((item) => ("children" in item ? item.children : [item]));

/** The page ids a pages field holds (HF-8), whatever a file holds there. */
export const pageIdsOf = (value: unknown): ReadonlySet<string> =>
  new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);

/**
 * The links Menu links shows (HF-8): the menu's, but for the pages it leaves out, then the pages
 * it adds that the menu doesn't show, in page order. So a page hidden in the menu, shown as the
 * Header's button, can still be in the Footer, and the Footer's links still follow the menu.
 */
const menuLinksOf = (
  values: Readonly<Record<string, unknown>>,
  context: RenderContext,
): NavLink[] => {
  const leftOut = pageIdsOf(values.leaveOut);
  const added = pageIdsOf(values.add);
  const menu = linksOf(context.navigation).filter(
    (link) => link.pageId === undefined || !leftOut.has(link.pageId),
  );
  const inMenu = new Set(menu.map((link) => link.pageId));
  const more = (context.pageLinks ?? []).filter(
    (link) => link.pageId !== undefined && added.has(link.pageId) && !inMenu.has(link.pageId),
  );
  return [...menu, ...more];
};

/**
 * *Cookie settings* in the Footer of a site with Google Analytics and its consent banner (#539,
 * B7): the `consent` behaviour shows it and reopens the banner with it, so a visitor can change
 * their choice as easily as they made it. Hidden as written: without the script there is no banner
 * to reopen, and nothing is counted.
 */
function CookieSettings({ siteText }: { readonly siteText: SiteText }) {
  return (
    <button type="button" className="link link-hover" data-wf-consent-open="" hidden>
      {siteText("siteText.consent.settings")}
    </button>
  );
}

/**
 * The site menu's links, dropdowns' too, in a Footer column (HF-4, 5.39): they change with the
 * menu. It can leave some of the menu's pages out and add others (HF-8). With none to show, it
 * draws nothing.
 */
const menuLinks = defineComponent({
  label: t("element.menuLinks"),
  icon: "square-menu",
  place: "child",
  fields: {
    leaveOut: {
      kind: "pages",
      label: t("field.menuLinksLeaveOut"),
      help: t("field.menuLinksLeaveOut.help"),
      from: "menu",
    },
    add: {
      kind: "pages",
      label: t("field.menuLinksAdd"),
      help: t("field.menuLinksAdd.help"),
      from: "others",
    },
  },
  defaults: { leaveOut: [], add: [] },
  render: ({ values, context }) => {
    const links = menuLinksOf(values, context);
    if (links.length === 0) return null;
    return (
      <nav
        aria-label={context.siteText("siteText.footerNavigation")}
        className="flex flex-col gap-2"
      >
        {links.map((link, index) => (
          <NavAnchor
            key={link.id ?? `${index}:${link.href}`}
            link={link}
            className="link link-hover"
          />
        ))}
      </nav>
    );
  },
});

/**
 * Whether a column's slot value shows anything: on the canvas (a component) always, there to drop
 * into; in the export, a list with an element that isn't hidden, Menu links only with links to
 * show (a site with no menu draws none).
 */
const holdsShown = (slot: unknown, context: RenderContext): boolean =>
  typeof slot === "function" ||
  (isChildList(slot) &&
    slot.some(
      (node) =>
        node.props.hidden !== true &&
        (node.type !== "MenuLinks" || menuLinksOf(node.props, context).length > 0),
    ));

/** The site's Footer in its Footer region, `footer` (C5), which Contact buttons can follow. */
export const footerIn = (footer: readonly NodeDoc[]): NodeDoc | undefined =>
  footer.find(({ type }) => type === "Footer");

/**
 * Whether one of the Footer's `columns`, as stored, is shown and has something shown in it, each
 * list of nodes read with `read`.
 */
const columnsShow = (
  columns: unknown,
  context: RenderContext,
  read: (list: unknown) => readonly NodeDoc[] = nodesIn,
): boolean =>
  read(columns).some(
    (column) => isShown(column) && holdsShown(read(column.props.content), context),
  );

/**
 * `RenderContext.footerColumns` for the page's Footer region, `footer`: whether a build shows any
 * of the Footer's columns, by the rule its own render has, passing over what the build leaves out
 * ({@link leftOutBy}). Undefined without a Footer. The canvas alone asks (#2983): there the Footer
 * is given its columns as a place to drop into, not what they hold.
 */
export function footerColumnsOf(
  footer: readonly NodeDoc[],
  library: ComponentLibrary,
  context: RenderContext,
): RenderContext["footerColumns"] {
  const node = footerIn(footer);
  if (node === undefined) return undefined;
  const built = (list: unknown) =>
    nodesIn(list).filter((each) => leftOutBy(library.components, each) === undefined);
  return columnsShow(node.props.columns, context, built) ? "shown" : "none";
}

/**
 * Whether element `id` among `nodes` is in a Footer column (5.39), where a section draws its
 * column form: Advanced mode's CSS tab draws it so too, as the export writes it.
 */
export function inFooterColumn(nodes: readonly NodeDoc[], id: string, inside = false): boolean {
  return nodes.some((node) => {
    if (node.props.id === id) return inside;
    const within = inside || node.type === FOOTER_COLUMN;
    return Object.values(node.props).some(
      (value) => isChildList(value) && inFooterColumn(value, id, within),
    );
  });
}

/**
 * One column of the Footer (HF-4, 5.39): elements one under another. Contact details and a
 * Newsletter signup in it draw their column forms.
 */
const footerColumn = defineComponent({
  label: t("element.footerColumn"),
  icon: "columns-3",
  place: "child",
  // The Footer never writes the page's main heading (product owner, 23 Nov): a large Heading in
  // it is an `<h2>` at the same size, and the page's own heading, or its first section title, is
  // still its `<h1>`.
  noMainHeading: true,
  fields: {
    content: { kind: "slot", label: t("field.content"), allow: [...FOOTER_COLUMN_TYPES] },
  },
  defaults: { content: [] },
  render: ({ values, slots, context }) => {
    // The export leaves out a column with nothing shown in it, so it takes no room beside the
    // others. On the canvas the slot is a component, there to drop into; so is it where the canvas's
    // classes are collected, which has `footerColumns` as the canvas does.
    const { content } = values as Readonly<Record<string, unknown>>;
    if (!holdsShown(content, context) && context.footerColumns === undefined) return null;
    const Content = slots.content;
    return (
      <div className="site-footer-column min-w-0">
        <FooterColumnContext value>
          <Content className="flex flex-col gap-3" />
        </FooterColumnContext>
      </div>
    );
  },
});

/**
 * The shared Footer (C5), in one of two layouts (2.6), centred or to the sides. Its columns hold
 * elements (HF-4, 5.39), side by side on wider screens and one under another on phones; its text,
 * its own small links (HF-5) and Cookie settings are its bottom line, under them over a rule.
 * Without columns, it draws as it did before them; on the canvas, under the place to add them.
 */
const footer = defineComponent({
  label: t("layout.footer"),
  icon: "dock",
  place: "layout",
  variants: optionsOf("field.footerLayout.", FOOTER_LAYOUTS),
  // The background it draws, as data, for the contrast of text in its columns (#2935).
  ownSurface: [{ draws: { ground: "base-200" } }],
  fields: {
    text: {
      kind: "text",
      label: t("field.text"),
      inline: true,
      bindable: [
        "contact.businessName",
        "contact.address",
        "contact.phone",
        "contact.email",
        "contact.openingHoursNote",
      ],
    },
    columns: {
      kind: "slot",
      label: t("field.footerColumns"),
      allow: [FOOTER_COLUMN],
      max: MAX_FOOTER_COLUMNS,
      // One Menu links: two would write two "Footer navigation" landmarks.
      once: ["MenuLinks"],
    },
    // Small links of its own, apart from the menu (HF-5): Privacy, Terms.
    links: {
      kind: "pages",
      label: t("field.footerLinks"),
      help: t("field.footerLinks.help"),
      from: "all",
    },
    contentWidth: CONTENT_WIDTH_FIELD,
  },
  // Full, as it was before it had a content width (HF-10); the templates start at Wide.
  defaults: { text: t("starter.footer"), columns: [], links: [], contentWidth: "full" },
  render: ({ values, slots, context }) => {
    const frame = (grid: string, children: ReactNode) =>
      footerFrame(values.contentWidth, grid, children);
    const content = boundText(values, "text", context);
    const text = content === null ? null : <p>{content}</p>;
    const cookies =
      context.cookieSettings === true ? <CookieSettings siteText={context.siteText} /> : null;
    // Its own small links (HF-5), in page order: none, and it draws as it did before them.
    const chosen = pageIdsOf(values.links);
    const linked = (context.pageLinks ?? []).filter(
      (link) => link.pageId !== undefined && chosen.has(link.pageId),
    );
    const links =
      linked.length === 0 ? null : (
        <nav
          aria-label={context.siteText("siteText.footerLinks")}
          className="site-footer-links flex flex-wrap gap-x-4 gap-y-1"
        >
          {linked.map((link) => (
            <NavAnchor key={link.pageId} link={link} className="link link-hover" />
          ))}
        </nav>
      );
    const centred = values.variant === "centred";
    // Without columns, as it was before them: its text, links and Cookie settings side by side,
    // centred, or to one side.
    const plainGrid = centred ? "footer footer-center" : "footer sm:footer-horizontal";
    const own = (
      <>
        {text}
        {links}
        {cookies}
      </>
    );
    const plain = centred ? own : <aside>{own}</aside>;
    // The export leaves out the grid of a Footer with nothing shown in its columns, so a Footer of
    // its text alone is drawn as it was before columns. On the canvas the slot is a component,
    // there to drop into, so the grid stays, and `footerColumns` says whether it shows anything.
    const stored: unknown = (values as Readonly<Record<string, unknown>>).columns;
    const { footerColumns } = context;
    const shown =
      footerColumns === undefined
        ? typeof stored === "function" || columnsShow(stored, context)
        : footerColumns === "shown";
    if (!shown && footerColumns === undefined) return frame(plainGrid, plain);
    const Columns = slots.columns;
    // Centred, its columns' tops line up, as in the Columns layout: daisyUI's footer-center would
    // centre each column down the height of the tallest (#1368).
    const columns = (
      <Columns
        className={`site-footer-columns grid w-full gap-8 sm:grid-flow-col sm:auto-cols-fr${centred ? " items-start" : ""}`}
      />
    );
    /** What goes under the columns: nothing, where the Footer has only them. */
    const under = () => {
      if (text === null && links === null && cookies === null) return null;
      // Nothing in them yet, on the canvas: what the site draws, whole (#2983). daisyUI lays out a
      // footer's children as grids themselves, so to the sides it's the site's own, and centred it's
      // a row of the Footer's, with its gaps, which the theme's Spacing leaves alone. Never a second `footer` in it, which a site's own CSS would reach too.
      if (!shown) {
        if (!centred) return plain;
        return <div className="w-full grid-flow-col-dense gap-x-[1rem] gap-y-[2.5rem]">{own}</div>;
      }
      // Its bottom line (#1368, HF-5), over a rule: its text, links and Cookie settings side by
      // side, wrapping on a phone.
      if (centred) {
        return (
          <div className="site-footer-line flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1 border-base-content/15 border-t pt-6">
            {own}
          </div>
        );
      }
      // The © line where it belongs, not a narrow first column beside the logo; its links and
      // Cookie settings at the other end.
      return (
        <div className="site-footer-line flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 border-base-content/15 border-t pt-6">
          {text}
          {links === null && cookies === null ? null : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {links}
              {cookies}
            </div>
          )}
        </div>
      );
    };
    // The columns first either way, so on the canvas they stay the same element, drops and all, as
    // the first thing goes into them. daisyUI's footer-center lays its children out in a row, so
    // a centred Footer flows by rows.
    return frame(
      centred ? "footer footer-center grid-flow-row" : "footer",
      <>
        {columns}
        {under()}
      </>,
    );
  },
});

/** The text straight in the Footer, on its frame's fill, which {@link footerFrame} draws. */
const FOOTER_TEXT = onEveryDevice(givenText({ text: "base-content", on: "base-200", by: "frame" }));

/**
 * The Footer's `<footer>`, its background spanning the page, around `children` laid out by daisyUI's
 * footer grid (`grid`). At Full, the `<footer>` is the grid, as it was before the Footer had a
 * content width; capped, the grid is inside it, no wider than a section at that width (HF-10).
 */
function footerFrame(width: ContentWidth, grid: string, content: ReactNode): ReactNode {
  // What its columns' elements are on (#3017): its own fill, not the page's.
  const children = <SectionBoxText texts={FOOTER_TEXT}>{content}</SectionBoxText>;
  if (width === "full") {
    return (
      <footer className={`site-footer ${grid} bg-base-200 p-8 text-base-content`}>
        {children}
      </footer>
    );
  }
  return (
    <footer className="site-footer bg-base-200 p-8 text-base-content">
      <div className={`site-footer-content mx-auto ${contentWidthClass(width)} ${grid}`}>
        {children}
      </div>
    </footer>
  );
}

/**
 * The shared Footer (C5), on every page and never added to one, and what its columns hold that
 * nothing else does (5.39).
 */
export const footerComponents: Readonly<Record<string, ComponentDef>> = {
  Footer: footer,
  [FOOTER_COLUMN]: footerColumn,
  MenuLinks: menuLinks,
};
