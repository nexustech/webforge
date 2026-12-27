import type { SiteText } from "@webforge/i18n/site-text";
import type { ReactNode } from "react";
import { isDocumentPath } from "../document-path.js";
import { type ButtonPlace, useOnGround } from "../on-ground.js";
import { PREVIEW_ATTRIBUTE } from "../previews.js";
import type { NavItem, NavLink } from "../schema.js";
import { StrokeIcon } from "../stroke-icon.js";
import { BUTTON_CLASSES } from "../typography.js";

/** Three-line menu icon, drawn inline so the site needs no icon font (C8). */
function MenuIcon() {
  return <StrokeIcon path="M4 6h16M4 12h16M4 18h16" size={24} />;
}

/** A link of the site's menu: marked if it's the page you're on, in a new tab or a download if set. */
export function NavAnchor({
  link,
  className,
}: {
  readonly link: NavLink;
  readonly className?: string;
}) {
  return (
    <a
      href={link.href}
      aria-current={link.current ? "page" : undefined}
      className={className}
      {...(link.newTab === true ? { target: "_blank", rel: "noopener" } : {})}
      {...(link.download === true && isDocumentPath(link.href) ? { download: "" } : {})}
    >
      {link.label}
    </a>
  );
}

/** One link of the navigation: a button ("Book now") or a plain link. */
function NavLinkItem({ link, place }: { readonly link: NavLink; readonly place: ButtonPlace }) {
  const onGround = useOnGround(place);
  return (
    <li>
      <NavAnchor
        link={link}
        {...(link.button === true
          ? { className: onGround(`${BUTTON_CLASSES.primarySmall} md:ml-2`) }
          : {})}
      />
    </li>
  );
}

/**
 * A dropdown's own item while one of its links is current: the current page's, or the section in
 * view's (5.10), in the menu's active colours, as daisyUI draws a current link.
 */
const CURRENT_DROPDOWN_CLASSES =
  "[details:has([aria-current])>&]:bg-(--menu-active-bg) [details:has([aria-current])>&]:text-(--menu-active-fg)";

/**
 * The navigation's items (F-ED-17): links, buttons and dropdowns. A dropdown is a `<details>`,
 * which its `<summary>` opens without the script too; `webforge.js`'s "menu" behaviour keeps one
 * open at a time and closes it with Escape, a click outside or focus moving on.
 */
function NavItems({
  items,
  joined = false,
  place,
}: {
  readonly items: readonly NavItem[];
  /** Where the links of the list itself are; a dropdown's are in its own panel, a box. */
  readonly place: ButtonPlace;
  /** In a Header joined to a section (HH-1): a dropdown's panel sets its own text colour. */
  readonly joined?: boolean;
}) {
  return (
    <>
      {items.map((item, index) => {
        if (!("children" in item)) {
          return <NavLinkItem key={item.id ?? `${index}:${item.href}`} link={item} place={place} />;
        }
        return (
          <li key={item.id ?? `${index}:${item.label}`}>
            <details className="site-submenu" data-wf-dropdown="">
              <summary className={CURRENT_DROPDOWN_CLASSES}>{item.label}</summary>
              <ul className={`md:z-20 md:w-48${joined ? " text-base-content" : ""}`}>
                {item.children.map((link, childIndex) => (
                  <NavLinkItem
                    key={link.id ?? `${childIndex}:${link.href}`}
                    link={link}
                    place="box"
                  />
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </>
  );
}

/**
 * The Header's navigation: its items in a row on wide screens; on small ones, a menu that its
 * button opens. The menu is a `<details>`, so it opens and closes without the script too, with a
 * tap on iOS, and is announced as expanded or collapsed (2.6); `webforge.js`'s "menu" behaviour
 * closes it with Escape, a click outside or a chosen link.
 *
 * The site's menu is drawn twice, once for each screen size: a closed `<details>` hides what it
 * holds, which CSS can't show again on wide screens. Both lists come from the same items through
 * {@link NavItems}, so they hold the same links; the Header's own button (HF-2) is drawn beside
 * the row, and last in the menu. A test checks they can't drift apart.
 */
export function HeaderNavigation({
  items,
  menuButton,
  menuOpen,
  joined,
  className,
  siteText,
}: {
  /** The menu's items: in the row on wide screens, and in the menu on small ones. */
  readonly items: readonly NavItem[];
  /** The Header's own button, last in the small screens' menu (HF-2). */
  readonly menuButton?: ReactNode;
  /** Shows the small screens' menu open: the canvas's *Show mobile menu* preview (UX-26). */
  readonly menuOpen: boolean;
  /**
   * In a Header joined to a section (HH-1), which has the section's text colour: the phone menu's
   * panel and the dropdowns, solid as always, set their own.
   */
  readonly joined: boolean;
  readonly className?: string;
  readonly siteText: SiteText;
}) {
  return (
    <nav aria-label={siteText("siteText.navigation")} className={className}>
      <ul className="menu menu-horizontal hidden p-0 md:flex">
        <NavItems items={items} joined={joined} place="header" />
      </ul>
      <details
        className="site-menu md:hidden"
        data-wf-menu=""
        {...(menuOpen ? { open: true, [PREVIEW_ATTRIBUTE]: "mobile-menu" } : {})}
      >
        <summary
          // In a joined Header (HH-1), in its colour on the section, as the links are.
          className={`${BUTTON_CLASSES.menu} list-none [&::-webkit-details-marker]:hidden${joined ? " text-inherit" : ""}`}
        >
          <MenuIcon />
          <span className="sr-only">{siteText("siteText.menu")}</span>
        </summary>
        <ul
          className={`menu absolute inset-x-0 top-full z-10 w-full bg-base-100 p-2 shadow${joined ? " text-base-content" : ""}`}
        >
          <NavItems items={items} joined={joined} place="box" />
          {menuButton}
        </ul>
      </details>
    </nav>
  );
}
