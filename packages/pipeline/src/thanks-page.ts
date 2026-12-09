import {
  escapeHtmlText,
  isChildList,
  type NodeDoc,
  type SitePage,
  type SiteSnapshot,
  THANKS_FIELD,
  THANKS_PATH,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { collectsOf, kindIn } from "@webforge/site-components/catalogue-data";
import { siteTextOf } from "./site-text.js";

/**
 * Whether `nodes`, or the elements in their slots, hold a form that isn't hidden and posts to Site
 * Settings' form service: one whose kind collects a message, by what it declares in `library`
 * (#1643, #1995). A sign-up posts to its own address, with its own page after.
 */
function holdsForm(nodes: readonly NodeDoc[], library: ComponentLibrary): boolean {
  return nodes.some((node) => {
    if (node.props.hidden === true) return false;
    const kind = kindIn(library.components, node.type);
    if (collectsOf(kind?.collects, node.props, kind?.defaults)?.what === "message") return true;
    return Object.values(node.props).some(
      (value) => isChildList(value) && holdsForm(value, library),
    );
  });
}

/** A node of `type` with its component's defaults and `props`. */
const node = (
  library: ComponentLibrary,
  type: string,
  props: Record<string, unknown>,
): NodeDoc => ({
  type,
  props: {
    ...structuredClone(library.components[type]?.defaults ?? {}),
    ...props,
  } as NodeDoc["props"],
});

/**
 * The thank-you page the export makes for a site without one (3.7, B3): a heading, a line saying
 * the message is on its way and a button back to the home page, with the site's Header and Footer,
 * out of the navigation.
 */
function madeThanksPage(site: SiteSnapshot, library: ComponentLibrary): SitePage {
  const home = site.pages.find((page) => page.path === "index");
  const siteText = siteTextOf(site);
  return {
    id: THANKS_PATH,
    path: THANKS_PATH,
    title: siteText("siteText.thanks.title"),
    hideFromNavigation: true,
    // Nothing for search engines: it is only reached by sending a form (3.15, SEO-2).
    hideFromSearch: true,
    doc: {
      root: { props: {} },
      content: [
        node(library, "Section", {
          id: "thank-you",
          content: [
            node(library, "Heading", {
              id: "thank-you-heading",
              text: siteText("siteText.thanks.title"),
              size: "large",
            }),
            node(library, "Text", {
              id: "thank-you-text",
              text: `<p>${escapeHtmlText(siteText("siteText.thanks.text"))}</p>`,
            }),
            ...(home === undefined
              ? []
              : [
                  node(library, "Button", {
                    id: "thank-you-home",
                    label: siteText("siteText.thanks.home"),
                    link: { kind: "page", pageId: home.id },
                  }),
                ]),
          ],
        }),
      ],
    },
  };
}

/**
 * `site` with its thank-you page, and that page's address for the forms (3.7): when its form service
 * can send a visitor there after sending (`THANKS_FIELD`), a page holds a form that posts to it, and
 * Site Settings have the web address the service needs to make a whole address of. The site's own
 * page at `thank-you` is used if it has one; else the export makes one. Otherwise the site is as it
 * was, and the service shows its own thank-you page.
 *
 * Netlify Forms on Netlify (`onNetlify`, 4.2) show the page at the form's `action`, a path from the
 * site's root, which Netlify serves: no web address is needed.
 */
export function withThanksPage(
  site: SiteSnapshot,
  library: ComponentLibrary,
  onNetlify = false,
): { readonly site: SiteSnapshot; readonly thanksPage?: string } {
  const address = site.settings?.["address.url"]?.trim().replace(/\/+$/, "") ?? "";
  const kind = site.formService?.kind;
  const netlify = onNetlify && kind === "netlify";
  const redirects = kind !== undefined && THANKS_FIELD[kind] !== undefined;
  const forms = [
    site.layout.header,
    site.layout.footer,
    ...site.pages.map((page) => page.doc.content),
  ];
  const canRedirect = netlify || (redirects && address.startsWith("https://"));
  if (!canRedirect || !forms.some((nodes) => holdsForm(nodes, library))) return { site };
  const thanksPage = `${netlify ? "" : address}/${THANKS_PATH}.html`;
  if (site.pages.some((page) => page.path === THANKS_PATH)) return { site, thanksPage };
  return { site: { ...site, pages: [...site.pages, madeThanksPage(site, library)] }, thanksPage };
}
