import { siteTextFor } from "@webforge/i18n/site-text";
import {
  expandSharedCopies,
  type NodeDoc,
  RING_INSIDE_CLASS,
  SHARED_COPY_TYPE,
  type SharedSectionId,
} from "@webforge/model";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { siteLibrary, starterLayout, starterPage } from "./catalogue/index.js";
import { type EditPreviews, PREVIEW_ATTRIBUTE } from "./previews.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import {
  behavioursUsedBy,
  documentsLinkedBy,
  mediaUsedBy,
  renderNodesToHtml,
  walkNodes,
} from "./render-static.js";
import type { RenderContext, ResolvedImage } from "./schema.js";

const heroImage: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "assets/img/hero-640.webp 640w" }],
  src: "assets/img/hero-640.jpg",
  fallback: { type: "image/jpeg", srcset: "assets/img/hero-640.jpg 640w" },
  width: 640,
  height: 427,
  alt: "Our bakery",
  objectPosition: "30% 50%",
};

const context: RenderContext = {
  siteText: siteTextFor("en"),
  navigation: [
    { label: "Home", href: "index.html", current: true },
    { label: "About", href: "about.html", current: false },
  ],
  link: (target) => `${target}.html`,
  href: (link) => (link.kind === "page" ? `${link.pageId}.html` : "#"),
  image: (id) => (id === "hero" ? heroImage : null),
  setting: (key) => (key === "general.name" ? "Rosa's Bakery" : undefined),
};

const faqNodes: NodeDoc[] = [
  {
    type: "Faq",
    props: {
      id: "faq",
      title: "Questions",
      items: [
        {
          type: "FaqItem",
          props: { id: "q1", question: "Open on Sunday?", answer: "<p>Yes, 9 to 5.</p>" },
        },
      ],
    },
  },
];

describe("renderNodesToHtml", () => {
  it("renders a page's sections and elements without editor wrappers", () => {
    const html = renderNodesToHtml(starterPage().content, siteLibrary, context);

    expect(html).toBe(
      // A new Section is Wide, its column inside its padding (3.21).
      '<section class="site-section px-4 py-16"><div class="mx-auto max-w-6xl space-y-6">' +
        '<h1 class="site-heading font-heading text-h1">Welcome to our business</h1>' +
        '<div class="site-text text-body [&amp;_a:not(.btn)]:[text-decoration-line:var(--wf-link-decoration,underline)] [&amp;_a:not(.btn):hover]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn):focus-visible]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn)]:[color:var(--wf-link-color,currentColor)] [&amp;_p+p]:mt-4 [&amp;_ol]:my-3 [&amp;_ol]:list-decimal [&amp;_ol]:pl-6 [&amp;_ul]:my-3 [&amp;_ul]:list-disc [&amp;_ul]:pl-6">' +
        '<div class="contents"><p>Tell visitors what you do and why they will love it.</p></div>' +
        "</div></div></section>",
    );
  });

  it("sanitises rich text: scripts, event handlers and javascript: links are dropped", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Text",
        props: {
          id: "t",
          text: '<p onclick="x()">Hi<script>alert(1)</script> <a href="javascript:alert(1)">a</a> <a href="https://example.com" style="color:red">b</a></p><style>body{}</style>',
        },
      },
    ];

    const html = renderNodesToHtml(nodes, siteLibrary, context);

    expect(html).toContain('<p>Hi <a>a</a> <a href="https://example.com">b</a></p>');
    expect(html).not.toMatch(/script|onclick|javascript|style=|<style/);
  });

  it("keeps a paragraph's alignment, and no other style (F-ED-3)", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Text",
        props: {
          id: "t",
          text: '<p style="text-align: center; color: red">Hi</p><p style="font-size: 40px">Big</p><p style="text-align: url(x)">Odd</p>',
        },
      },
    ];

    const html = renderNodesToHtml(nodes, siteLibrary, context);

    expect(html).toContain('<p style="text-align:center">Hi</p><p>Big</p><p>Odd</p>');
  });

  // Hostile input a future sanitize-html upgrade must keep refusing (#160 review).
  it.each([
    ['<p style="text-align: url(x)">a</p>', "<p>a</p>"],
    [
      '<p style="text-align: center; text-align: expression(alert(1))">a</p>',
      '<p style="text-align:center">a</p>',
    ],
    // A CSS escape: `\63 enter` is "center".
    ['<p style="text-align: \\63 enter">a</p>', "<p>a</p>"],
    ['<p style="TEXT-ALIGN: CENTER">a</p>', "<p>a</p>"],
    ['<p style="text-align: center;}body{color:red">a</p>', '<p style="text-align:center">a</p>'],
    ['<p style="background: url(javascript:alert(1))">a</p>', "<p>a</p>"],
    ['<ul><li style="text-align: center">a</li></ul>', "<ul><li>a</li></ul>"],
    ['<p><a href="javascript:alert(1)">a</a></p>', "<p><a>a</a></p>"],
    ['<p><a href=" JavaScript:alert(1)">a</a></p>', "<p><a>a</a></p>"],
    ['<p><a href="data:text/html,x">a</a></p>', "<p><a>a</a></p>"],
    ['<p><a href="//evil.example/x">a</a></p>', "<p><a>a</a></p>"],
  ])("refuses hostile rich text: %s", (text, expected) => {
    const nodes: NodeDoc[] = [{ type: "Text", props: { id: "t", text } }];

    expect(renderNodesToHtml(nodes, siteLibrary, context)).toContain(
      `<div class="contents">${expected}</div>`,
    );
  });

  it("points rich text's links to the site's pages at their files, new tabs as the dialog makes them", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Text",
        props: {
          id: "t",
          text:
            '<p><a href="webforge:page/page-about">About</a> ' +
            '<a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com">Web</a> ' +
            '<a target="_top" rel="opener" href="https://example.com/x">Top</a></p>',
        },
      },
    ];

    expect(renderNodesToHtml(nodes, siteLibrary, context)).toContain(
      '<p><a href="page-about.html">About</a> ' +
        '<a href="https://example.com" target="_blank" rel="noopener">Web</a> ' +
        '<a href="https://example.com/x">Top</a></p>',
    );
  });

  it("points rich text's links to documents at their files, saved when so set (1.28)", () => {
    const documents: RenderContext = {
      ...context,
      href: (link) =>
        link.kind === "file" && link.mediaId === "menu" ? `files/${link.mediaId}.pdf` : "#",
    };
    const nodes: NodeDoc[] = [
      {
        type: "Text",
        props: {
          id: "t",
          text:
            '<p><a target="_blank" href="webforge:file/menu">Menu</a> ' +
            '<a href="webforge:file/menu?download">Save</a> ' +
            '<a href="webforge:file/gone?download">Gone</a> ' +
            '<a href="https://example.com" download="evil.exe">Web</a> ' +
            '<a href="about.html" download>Page</a></p>',
        },
      },
    ];

    expect(renderNodesToHtml(nodes, siteLibrary, documents)).toContain(
      '<p><a href="files/menu.pdf" target="_blank" rel="noopener">Menu</a> ' +
        '<a href="files/menu.pdf" download>Save</a> ' +
        // `download` only on a document's file: never on `#` (a deleted document), a web address
        // or a page, where it would save that page instead.
        '<a href="#">Gone</a> ' +
        '<a href="https://example.com">Web</a> ' +
        '<a href="about.html">Page</a></p>',
    );
  });

  it("renders the header with navigation, the current page and the menu toggle", () => {
    const html = renderNodesToHtml(starterLayout("Rosa's Bakery").header, siteLibrary, context);

    expect(html).toContain(
      '<a class="font-heading text-xl font-bold" href="index.html">Rosa&#x27;s Bakery</a>',
    );
    expect(html).toContain('<nav aria-label="Main navigation">');
    // A row on wide screens; on small ones a menu that opens without the script too (2.6).
    expect(html).toContain('<ul class="menu menu-horizontal hidden p-0 md:flex">');
    expect(html).toContain('<details class="site-menu md:hidden" data-wf-menu="">');
    expect(html).toContain('<span class="sr-only">Menu</span></summary>');
    expect(html.match(/<a href="index.html" aria-current="page">Home<\/a>/g)).toHaveLength(2);
    expect(html).toContain('<a href="about.html">About</a>');
  });

  it("renders the menu's buttons, new tabs and dropdowns (F-ED-17)", () => {
    const html = renderNodesToHtml(starterLayout("Rosa's Bakery").header, siteLibrary, {
      ...context,
      navigation: [
        {
          label: "Visit us",
          current: false,
          children: [
            { label: "Questions", href: "index.html#questions", current: false },
            { label: "Find us", href: "https://example.com/map", current: false, newTab: true },
          ],
        },
        { label: "Order a cake", href: "about.html", current: false, button: true },
      ],
    });

    // The dropdown: a <details>, which opens and says whether it is open without the script too,
    // its own item drawn as current while one of its links is (5.10).
    expect(html).toContain(
      '<details class="site-submenu" data-wf-dropdown=""><summary class="[details:has([aria-current])&gt;&amp;]:bg-(--menu-active-bg) [details:has([aria-current])&gt;&amp;]:text-(--menu-active-fg)">Visit us</summary><ul class="md:z-20 md:w-48"',
    );
    expect(html).toContain('<a href="index.html#questions">Questions</a>');
    expect(html).toContain(
      '<a href="https://example.com/map" target="_blank" rel="noopener">Find us</a>',
    );
    expect(html).toContain(
      '<a href="about.html" class="btn btn-primary btn-sm md:ml-2">Order a cake</a>',
    );
  });

  it("holds the same links in the row on wide screens as in the menu on small ones (2.6)", () => {
    const [header] = starterLayout("Bakery").header;
    if (header === undefined) throw new Error("No Header");
    const navigation: RenderContext["navigation"] = [
      { label: "Home", href: "index.html", current: true },
      {
        label: "Visit us",
        current: false,
        children: [
          { label: "Questions", href: "index.html#questions", current: false },
          { label: "Find us", href: "https://example.com/map", current: false, newTab: true },
        ],
      },
      { label: "Book now", href: "about.html", current: false, button: true },
    ];
    /** The links (their whole tags) between `start` and `end` in `html`, in order. */
    const linksIn = (html: string, start: string, end: string) => {
      const from = html.indexOf(start);
      return html.slice(from, html.indexOf(end, from)).match(/<a [^>]*>[^<]*<\/a>/g) ?? [];
    };

    for (const variant of ["left", "centred", "split"]) {
      const html = renderNodesToHtml(
        [{ ...header, props: { ...header.props, variant } }],
        siteLibrary,
        { ...context, navigation },
      );
      const row = linksIn(html, '<ul class="menu menu-horizontal', '<details class="site-menu');
      const menu = linksIn(html, '<details class="site-menu', "</nav>");
      // The split layout draws its last link as a button beside the row instead.
      const beside = linksIn(html, "</nav>", "</header>");
      const plain = (tag: string) => tag.replace(/ class="[^"]*"/, "");

      expect(menu, variant).toHaveLength(4);
      expect([...row, ...beside].map(plain), variant).toEqual(menu.map(plain));
    }
  });

  it("puts the Header's button in any layout, beside the row and last in the phone menu (HF-2)", () => {
    const [header] = starterLayout("Bakery").header;
    if (header === undefined) throw new Error("No Header");
    const withButton = (props: Record<string, unknown>): NodeDoc[] => [
      { ...header, props: { ...header.props, button: true, buttonLabel: "Call us", ...props } },
    ];
    const call = { buttonLink: { kind: "page", pageId: "contact" } };

    for (const variant of ["left", "centred", "split"]) {
      const html = renderNodesToHtml(withButton({ variant, ...call }), siteLibrary, context);
      // Beside the row on wide screens, and last in the phone menu.
      expect(html, variant).toContain(
        '<a class="btn btn-primary hidden md:inline-flex" href="contact.html">Call us</a>',
      );
      expect(html, variant).toMatch(
        /<li><a class="btn btn-primary btn-sm" href="contact.html">Call us<\/a><\/li><\/ul><\/details>/,
      );
      // The menu's links all stay in the row.
      expect(html.match(/>About<\/a>/g), variant).toHaveLength(2);
    }

    // Off, or without its text: no button. Without its link: none in the export.
    for (const props of [{ button: false, ...call }, { buttonLabel: " ", ...call }, {}]) {
      expect(renderNodesToHtml(withButton(props), siteLibrary, context)).not.toContain("Call us");
    }
  });

  it("puts the centred Header's site name above its menu, with no wrapper (2.6)", () => {
    const [header] = starterLayout("Bakery").header;
    if (header === undefined) throw new Error("No Header");

    const html = renderNodesToHtml(
      [{ ...header, props: { ...header.props, variant: "centred" } }],
      siteLibrary,
      context,
    );

    expect(html).toContain("md:flex-col md:justify-center");
    expect(html).toMatch(/<header [^>]*><a class="font-heading text-xl font-bold"/);
    expect(html).not.toContain("btn-primary hidden");
  });

  it("lists the menu's links, dropdowns' too, in the Footer's columns (2.6, 5.39)", () => {
    const html = renderNodesToHtml(
      [
        {
          type: "Footer",
          props: {
            id: "footer",
            text: "Thanks.",
            variant: "columns",
            columns: [
              {
                type: "FooterColumn",
                props: { id: "links", content: [{ type: "MenuLinks", props: { id: "menu" } }] },
              },
            ],
          },
        },
      ],
      siteLibrary,
      {
        ...context,
        navigation: [
          { label: "Home", href: "index.html", current: true },
          {
            label: "Visit us",
            current: false,
            children: [
              { label: "Find us", href: "https://example.com/map", current: false, newTab: true },
            ],
          },
        ],
      },
    );

    expect(html).toContain('<nav aria-label="Footer navigation"');
    expect(html).toContain(
      '<a href="index.html" aria-current="page" class="link link-hover">Home</a>',
    );
    expect(html).toContain(
      '<a href="https://example.com/map" class="link link-hover" target="_blank" rel="noopener">Find us</a>',
    );
    expect(html).not.toContain("Visit us");
  });

  it("leaves the menu's pages out of Menu links, and adds others after them (HF-8)", () => {
    const footer = (menu: Record<string, unknown>) =>
      renderNodesToHtml(
        [
          {
            type: "Footer",
            props: {
              id: "footer",
              variant: "columns",
              columns: [
                {
                  type: "FooterColumn",
                  props: {
                    id: "links",
                    content: [{ type: "MenuLinks", props: { id: "menu", ...menu } }],
                  },
                },
              ],
            },
          },
        ],
        siteLibrary,
        {
          ...context,
          navigation: [
            {
              id: "item-home",
              pageId: "page-home",
              label: "Home",
              href: "index.html",
              current: true,
            },
            {
              id: "item-menu",
              pageId: "page-menu",
              label: "Our menu",
              href: "menu.html",
              current: false,
            },
            { id: "item-map", label: "Find us", href: "https://example.com/map", current: false },
          ],
          pageLinks: [
            {
              id: "page-home",
              pageId: "page-home",
              label: "Home",
              href: "index.html",
              current: true,
            },
            {
              id: "page-menu",
              pageId: "page-menu",
              label: "Menu",
              href: "menu.html",
              current: false,
            },
            {
              id: "page-download",
              pageId: "page-download",
              label: "Download",
              href: "download.html",
              current: false,
            },
            {
              id: "page-privacy",
              pageId: "page-privacy",
              label: "Privacy",
              href: "privacy.html",
              current: false,
            },
          ],
        },
      );
    const names = (html: string) =>
      [...html.matchAll(/class="link link-hover"[^>]*>([^<]+)</g)].map((m) => m[1]);

    // As the menu has them, unless it says otherwise.
    expect(names(footer({}))).toEqual(["Home", "Our menu", "Find us"]);
    expect(
      names(
        footer({ leaveOut: ["page-menu"], add: ["page-privacy", "page-download", "page-home"] }),
      ),
    ).toEqual(["Home", "Find us", "Download", "Privacy"]);
    // A page deleted since is skipped; with nothing left, it draws nothing.
    expect(names(footer({ add: ["page-gone"] }))).toEqual(["Home", "Our menu", "Find us"]);
    const empty = renderNodesToHtml(
      [{ type: "MenuLinks", props: { id: "menu", leaveOut: ["page-home"] } }],
      siteLibrary,
      {
        ...context,
        navigation: [{ pageId: "page-home", label: "Home", href: "index.html", current: true }],
      },
    );
    expect(empty).toBe("");
  });

  it("draws the Footer's columns of elements side by side, its text under them (HF-4, HF-5)", () => {
    const column = (id: string, content: readonly NodeDoc[]) => ({
      type: "FooterColumn",
      props: { id, content },
    });
    const html = renderNodesToHtml(
      [
        {
          type: "Footer",
          props: {
            id: "footer",
            text: "Thanks.",
            variant: "columns",
            columns: [
              column("a", [
                { type: "Heading", props: { id: "h", text: "Find us", size: "small" } },
                { type: "Text", props: { id: "t", text: "<p>1 High Street</p>" } },
              ]),
              column("b", [
                { type: "ContactDetails", props: { id: "c", title: "Visit", text: "<p>Hi</p>" } },
              ]),
              column("c", [
                { type: "Newsletter", props: { id: "n", title: "News", text: "<p>Join</p>" } },
              ]),
            ],
          },
        },
      ],
      siteLibrary,
      context,
    );

    expect(html).toContain(
      '<footer class="site-footer footer bg-base-200 p-8 text-base-content"><div class="site-footer-columns grid w-full gap-8 sm:grid-flow-col sm:auto-cols-fr"><div class="site-footer-column min-w-0">',
    );
    // Its text in the bottom line under them, not a narrow first column (HF-5).
    expect(html).toContain(
      '<div class="site-footer-line flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 border-base-content/15 border-t pt-6"><p>Thanks.</p></div></footer>',
    );
    expect(html).not.toContain("<aside>");
    expect(html.indexOf("Find us")).toBeLessThan(html.indexOf("Visit"));
    expect(html.indexOf("Visit")).toBeLessThan(html.indexOf("News"));
    // Contact details and a Newsletter signup in their column forms: no section, a small title,
    // an h2 as a Footer column's title is (#1922).
    expect(html).not.toContain("<section");
    expect(html).toContain(
      '<div class="site-contact space-y-4"><h2 class="font-heading text-h3">Visit</h2>',
    );
    expect(html).toContain(
      '<div class="site-newsletter space-y-4"><h2 class="font-heading text-h3">News</h2>',
    );
    expect(html).toContain("<form");
  });

  it("leaves out a column with nothing shown, and the grid when no column shows anything", () => {
    const text = (id: string, hidden?: boolean) => ({
      type: "Text",
      props: { id, text: `<p>${id}</p>`, ...(hidden === true ? { hidden } : {}) },
    });
    const footerWith = (columns: readonly NodeDoc[]) =>
      renderNodesToHtml(
        [{ type: "Footer", props: { id: "footer", text: "Thanks.", variant: "columns", columns } }],
        siteLibrary,
        context,
      );
    const column = (id: string, content: readonly NodeDoc[], hidden?: boolean) => ({
      type: "FooterColumn",
      props: { id, content, ...(hidden === true ? { hidden } : {}) },
    });

    const some = footerWith([
      column("a", []),
      column("b", [text("shown")]),
      column("c", [text("x", true)]),
    ]);
    expect(some.match(/class="site-footer-column /g)).toHaveLength(1);
    expect(some).toContain("shown");

    const none = footerWith([
      column("a", []),
      column("b", [text("y")], true),
      column("c", [text("x", true)]),
    ]);
    expect(none).not.toContain("site-footer-columns");
    expect(none).toBe(footerWith([]));

    // A migrated Columns Footer on a site with no menu: its Menu links show nothing.
    const noMenu = { ...context, navigation: [] };
    const links = renderNodesToHtml(
      [
        {
          type: "Footer",
          props: {
            id: "footer",
            text: "Thanks.",
            variant: "columns",
            columns: [column("links", [{ type: "MenuLinks", props: { id: "m" } }])],
          },
        },
      ],
      siteLibrary,
      noMenu,
    );
    expect(links).not.toContain("site-footer-column");
  });

  it("puts a section's anchor and Advanced options on its <section>, or its column form's root", () => {
    // A one-page site's menu goes to the Contact page's section by its anchor (5.9).
    const advanced = { anchorId: "contact", className: "extra", attributes: { title: "Visit" } };
    const contact = (id: string) => ({
      type: "ContactDetails",
      props: { id, title: "Visit", text: "<p>Hi</p>", advanced },
    });
    const page = renderNodesToHtml([contact("c")], siteLibrary, context);
    expect(page).toMatch(/<section class="site-contact [^"]* extra" title="Visit" id="contact">/);

    const footer = renderNodesToHtml(
      [
        {
          type: "Footer",
          props: {
            id: "footer",
            text: "Thanks.",
            columns: [{ type: "FooterColumn", props: { id: "a", content: [contact("d")] } }],
          },
        },
      ],
      siteLibrary,
      context,
    );
    expect(footer).toContain(
      '<div class="site-contact space-y-4 extra" title="Visit" id="contact">',
    );
  });

  it("exports no entrance and no background picture for a section in a Footer column (#1334)", () => {
    // Its column form draws neither: they're its frame's, which it leaves out there.
    const contact: NodeDoc = {
      type: "ContactDetails",
      props: { id: "c", entrance: "fade", backgroundImage: { mediaId: "bg" } },
    };
    const footer: NodeDoc = {
      type: "Footer",
      props: {
        id: "footer",
        text: "Thanks.",
        columns: [{ type: "FooterColumn", props: { id: "a", content: [contact] } }],
      },
    };

    expect(behavioursUsedBy([footer], siteLibrary)).toEqual([]);
    expect([...mediaUsedBy([footer], siteLibrary)]).toEqual([]);
    // On a page, its frame draws both.
    expect(behavioursUsedBy([contact], siteLibrary)).toEqual(["animate"]);
    expect([...mediaUsedBy([contact], siteLibrary)]).toEqual(["bg"]);
    // Each element is visited with the element holding it.
    const parents: string[] = [];
    walkNodes([footer], siteLibrary, (node, _def, parent) =>
      parents.push(`${node.props.id} in ${parent?.props.id ?? "nothing"}`),
    );
    expect(parents).toEqual(["footer in nothing", "a in footer", "c in a"]);
  });

  it("draws a Footer with no columns as before them, with no empty grid (5.39)", () => {
    for (const columns of [[], undefined]) {
      const html = renderNodesToHtml(
        [{ type: "Footer", props: { id: "footer", text: "Thanks.", variant: "centred", columns } }],
        siteLibrary,
        context,
      );
      expect(html).toBe(
        '<footer class="site-footer footer footer-center bg-base-200 p-8 text-base-content"><p>Thanks.</p></footer>',
      );
    }
  });

  it("puts a centred Footer's text and Cookie settings under its columns, side by side (#1368, HF-5)", () => {
    const html = renderNodesToHtml(
      [
        {
          type: "Footer",
          props: {
            id: "footer",
            text: "© 2026 nexustech",
            variant: "centred",
            columns: [
              {
                type: "FooterColumn",
                props: { id: "c", content: [{ type: "MenuLinks", props: { id: "menu" } }] },
              },
            ],
          },
        },
      ],
      siteLibrary,
      { ...context, cookieSettings: true },
    );
    // By rows, not daisyUI's footer-center columns: the columns first, the line under them.
    expect(html).toMatch(/^<footer class="[^"]*footer-center grid-flow-row[^"]*">/);
    expect(html.indexOf("site-footer-columns")).toBeLessThan(html.indexOf("site-footer-line"));
    expect(html).toContain(
      '<div class="site-footer-line flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1 border-base-content/15 border-t pt-6"><p>© 2026 nexustech</p><button type="button" class="link link-hover" data-wf-consent-open="" hidden="">Cookie settings</button></div></footer>',
    );
  });

  it("links its own pages in its bottom line, in page order, or draws as before (HF-5)", () => {
    const pageLinks = [
      { id: "page-home", pageId: "page-home", label: "Home", href: "index.html", current: true },
      {
        id: "page-privacy",
        pageId: "page-privacy",
        label: "Privacy",
        href: "privacy.html",
        current: false,
      },
      {
        id: "page-terms",
        pageId: "page-terms",
        label: "Terms",
        href: "terms.html",
        current: false,
      },
    ];
    const footer = (variant: string, links: readonly string[], columns: readonly NodeDoc[] = []) =>
      renderNodesToHtml(
        [{ type: "Footer", props: { id: "footer", text: "© Rosa's", variant, links, columns } }],
        siteLibrary,
        { ...context, pageLinks },
      );
    const menu: NodeDoc = {
      type: "FooterColumn",
      props: { id: "c", content: [{ type: "MenuLinks", props: { id: "menu" } }] },
    };
    const nav =
      '<nav aria-label="Footer links" class="site-footer-links flex flex-wrap gap-x-4 gap-y-1"><a href="privacy.html" class="link link-hover">Privacy</a><a href="terms.html" class="link link-hover">Terms</a></nav>';

    // Chosen in any order, drawn in page order; a page deleted since is skipped.
    expect(footer("columns", ["page-terms", "page-gone", "page-privacy"], [menu])).toContain(
      `<p>© Rosa&#x27;s</p><div class="flex flex-wrap items-center gap-x-4 gap-y-1">${nav}</div></div></footer>`,
    );
    expect(footer("centred", ["page-privacy", "page-terms"], [menu])).toContain(
      `<p>© Rosa&#x27;s</p>${nav}</div></footer>`,
    );
    // Without columns, beside its text, as Cookie settings is.
    expect(footer("columns", ["page-privacy", "page-terms"])).toContain(
      `<aside><p>© Rosa&#x27;s</p>${nav}</aside>`,
    );
    expect(footer("centred", ["page-privacy", "page-terms"])).toBe(
      `<footer class="site-footer footer footer-center bg-base-200 p-8 text-base-content"><p>© Rosa&#x27;s</p>${nav}</footer>`,
    );
    // None: as before, byte for byte.
    expect(footer("columns", [])).toBe(
      '<footer class="site-footer footer sm:footer-horizontal bg-base-200 p-8 text-base-content"><aside><p>© Rosa&#x27;s</p></aside></footer>',
    );
  });

  it("leaves Menu links out of a site with no menu (5.39)", () => {
    const html = renderNodesToHtml([{ type: "MenuLinks", props: { id: "menu" } }], siteLibrary, {
      ...context,
      navigation: [],
    });
    expect(html).toBe("");
  });

  it("links the site name to the home page, wherever it is in the navigation", () => {
    const reordered: RenderContext = { ...context, navigation: [...context.navigation].reverse() };

    const html = renderNodesToHtml(starterLayout("Bakery").header, siteLibrary, reordered);

    // The starter Header shows Site Settings' name, not the text it was created with (1.17).
    expect(html).toContain(
      '<a class="font-heading text-xl font-bold" href="index.html">Rosa&#x27;s Bakery</a>',
    );
  });

  it("shows Site Settings' logo in place of the name, named by it, or beside it (HF-1)", () => {
    const withLogo: RenderContext = { ...context, logo: "hero" };
    const header = (props: Record<string, unknown>) =>
      starterLayout("Bakery").header.map((node) => ({
        ...node,
        props: { ...node.props, ...props },
      }));

    const instead = renderNodesToHtml(header({}), siteLibrary, withLogo);
    // In its place by default, medium, the site's name its description; the name isn't repeated.
    expect(instead).toContain(
      '<a class="font-heading text-xl font-bold flex items-center gap-2 wf-ring" href="index.html"><picture>',
    );
    expect(instead).toContain('alt="Rosa&#x27;s Bakery"');
    expect(instead).toContain('class="h-10 md:h-12 w-auto max-w-48 object-contain md:max-w-64"');
    // At once, but after the page's first picture, which goes first.
    expect(instead).toContain('loading="eager"');
    expect(instead).not.toContain("fetchpriority");
    expect(instead).not.toContain("Rosa&#x27;s Bakery</a>");
    // The export's WebP, with the fallback.
    expect(instead).toContain('<source type="image/webp"');

    const beside = renderNodesToHtml(
      header({ logoPlace: "beside", logoSize: "large" }),
      siteLibrary,
      withLogo,
    );
    // Beside the name, the picture says nothing more: the name follows it.
    expect(beside).toContain('alt=""');
    expect(beside).toContain('class="h-10 md:h-16 w-auto max-w-48 object-contain md:max-w-64"');
    expect(beside).toContain("Rosa&#x27;s Bakery</a>");

    // A logo gone from Media, or none: the name, as before.
    for (const without of [{ ...context, logo: "gone" }, context]) {
      expect(renderNodesToHtml(header({}), siteLibrary, without)).toContain(
        '<a class="font-heading text-xl font-bold" href="index.html">Rosa&#x27;s Bakery</a>',
      );
    }
  });

  it("shows a field's own text until it is bound, and leaves an empty binding out", () => {
    const footer = (props: Record<string, unknown>): NodeDoc[] => [
      { type: "Footer", props: { id: "footer", text: "Thanks for visiting.", ...props } },
    ];

    expect(renderNodesToHtml(footer({}), siteLibrary, context)).toContain(
      "<p>Thanks for visiting.</p>",
    );
    // contact.phone is empty here: the export leaves it out, with no empty paragraph or heading.
    const empty = renderNodesToHtml(
      footer({ bindings: { text: "contact.phone" } }),
      siteLibrary,
      context,
    );
    expect(empty).toContain("site-footer");
    expect(empty).not.toContain("<p>");
    expect(
      renderNodesToHtml(
        [
          {
            type: "Heading",
            props: { id: "h", text: "Call", bindings: { text: "contact.phone" } },
          },
        ],
        siteLibrary,
        context,
      ),
    ).toBe("");
    // The canvas shows a hint instead.
    expect(
      renderNodesToHtml(footer({ bindings: { text: "contact.phone" } }), siteLibrary, {
        ...context,
        emptySetting: (key) => `Add ${key}`,
      }),
    ).toContain("<p>Add contact.phone</p>");
    // A binding to a setting that does not exist is ignored.
    expect(
      renderNodesToHtml(footer({ bindings: { text: "contact.fax" } }), siteLibrary, context),
    ).toContain("<p>Thanks for visiting.</p>");
  });

  it("renders a hero with a responsive image and a link to another page", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Fresh bread",
          text: "Daily",
          buttonLabel: "About us",
          buttonLink: "about",
          alignment: "left",
          image: { mediaId: "hero", alt: "Loaves on a shelf" },
        },
      },
    ];

    // The page's first section: its picture loads at once, and first (3.15, SEO-4).
    const html = renderNodesToHtml(nodes, siteLibrary, { ...context, firstSection: "hero" });

    expect(html).toContain(
      '<div class="hero-content max-w-[74rem] flex-col gap-10 lg:flex-row-reverse text-left">',
    );
    expect(html).toContain(
      '<source type="image/webp" srcSet="assets/img/hero-640.webp 640w" sizes="(min-width: 1024px) min(576px, 50vw), (min-width: 768px) min(576px, 100vw), min(576px, 100vw)"/>',
    );
    expect(html).toContain(
      'alt="Loaves on a shelf" loading="eager" fetchPriority="high" decoding="async"',
    );
    // Lower down the page, it waits until it's scrolled to, as every other picture does.
    expect(renderNodesToHtml(nodes, siteLibrary, context)).toContain(
      'alt="Loaves on a shelf" loading="lazy" decoding="async"',
    );
    // The focal point keeps the important part in view where CSS cuts the image (G14).
    expect(html).toContain('style="object-position:30% 50%"');
    expect(html).toContain('width="640" height="427"');
    expect(html).toContain('<a class="btn btn-primary" href="about.html">About us</a>');
  });

  describe("the Hero's layouts (2.6)", () => {
    const heroIn = (variant: string, props: Record<string, unknown> = {}) =>
      renderNodesToHtml(
        [
          {
            type: "Hero",
            props: {
              id: "hero",
              title: "Fresh bread",
              text: "Daily",
              buttonLabel: "About us",
              buttonLink: "about",
              alignment: "left",
              image: { mediaId: "hero", alt: "Loaves on a shelf" },
              variant,
              ...props,
            },
          },
        ],
        siteLibrary,
        context,
      );

    it("draws one button as it always has, and a second beside it, outlined, wrapping (HH-5)", () => {
      const first = '<a class="btn btn-primary" href="about.html">About us</a>';
      // What follows the Hero's text, up to the end of its first block.
      const buttonsOf = (html: string) => /Daily<\/p>([\s\S]*?<\/div>)/.exec(html)?.[1] ?? "";

      // One button: exactly the markup it had, in every layout off the picture.
      for (const layout of ["split", "centred", "minimal"]) {
        expect(buttonsOf(heroIn(layout)), layout).toBe(`${first}</div>`);
        expect(buttonsOf(heroIn(layout, { secondButtonLabel: "" })), layout).toBe(`${first}</div>`);
      }

      // Two: in a row that wraps, the second outlined, at the start for a left alignment.
      const two = buttonsOf(
        heroIn("split", { secondButtonLabel: "See the menu", secondButtonLink: "about" }),
      );
      expect(two).toBe(
        `<div class="flex flex-wrap gap-3">${first}<a class="btn btn-outline btn-primary wf-second-button" href="about.html">See the menu</a></div>`,
      );
      // Centred: the row too.
      expect(
        buttonsOf(
          heroIn("split", {
            alignment: "centre",
            secondButtonLabel: "See the menu",
            secondButtonLink: "about",
          }),
        ),
      ).toContain('<div class="flex flex-wrap justify-center gap-3">');
      expect(
        buttonsOf(
          heroIn("centred", { secondButtonLabel: "See the menu", secondButtonLink: "about" }),
        ),
      ).toContain("justify-center");
      // Text of spaces only is no text, for either button: no empty box.
      expect(buttonsOf(heroIn("split", { secondButtonLabel: "   " }))).toBe(`${first}</div>`);
      expect(buttonsOf(heroIn("split", { buttonLabel: "  " }))).not.toContain("btn");
      // With text and no link, the export leaves it out, as the first (#1256).
      expect(buttonsOf(heroIn("split", { secondButtonLabel: "See the menu" }))).not.toContain(
        "See the menu",
      );
    });

    it("gives the second button the text's colour on the picture, as its overlay's (HH-5)", () => {
      const second = (props: Record<string, unknown>) =>
        /<a class="([^"]*wf-second-button[^"]*)"/.exec(
          heroIn("background", {
            secondButtonLabel: "See the menu",
            secondButtonLink: "about",
            ...props,
          }),
        )?.[1];

      expect(second({ overlayColor: "neutral" })).toBe(
        "btn btn-outline btn-primary wf-second-button [--btn-color:var(--color-neutral-content)] [--btn-fg:var(--color-neutral)] wf-on-ground [--wf-ink:var(--color-neutral-content)] [--wf-paper:var(--color-neutral)]",
      );
      expect(second({ overlayColor: "base" })).toBe(
        "btn btn-outline btn-primary wf-second-button [--btn-color:var(--color-base-content)] [--btn-fg:var(--color-base-100)] wf-on-ground [--wf-ink:var(--color-base-content)] [--wf-paper:var(--color-base-100)]",
      );
      // Off the picture, in the brand colour, as an outline button is.
      expect(
        /<a class="([^"]*wf-second-button[^"]*)"/.exec(
          heroIn("split", { secondButtonLabel: "See the menu", secondButtonLink: "about" }),
        )?.[1],
      ).toBe("btn btn-outline btn-primary wf-second-button");
    });

    it("centres the text with the image below it, whatever the alignment", () => {
      // Medium, as centred Heroes were before 3.21 and format 10 keeps them.
      const html = heroIn("centred", { contentWidth: "medium" });

      expect(html).toContain(
        '<div class="hero-content max-w-[58rem] flex-col gap-10 text-center">',
      );
      expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("<picture>"));
      expect(html).toContain('sizes="(min-width: 896px) 896px, 100vw"');
    });

    it("sets the text over the image, which fills the section with its focal point in view", () => {
      // A Hero saved before HH-3, as format 21 opens it.
      const html = heroIn("background", { overlay: "70", overlayColor: "neutral" });

      expect(html).toContain(
        '<section class="site-hero relative flex min-h-[28rem] items-center justify-center overflow-hidden bg-neutral',
      );
      expect(html).toContain('sizes="100vw"');
      expect(html).toContain(
        'class="absolute inset-0 h-full w-full object-cover" style="object-position:30% 50%"',
      );
      // The overlay comes after the image, the text after both: drawn in that order, and as every
      // Hero drew them before HH-3, so a saved one's export is unchanged.
      expect(html.indexOf("<picture>")).toBeLessThan(html.indexOf("bg-neutral/70"));
      expect(html).toContain(
        '</picture><div class="absolute inset-0 bg-neutral/70"></div><div class="hero-content relative max-w-[74rem] w-full justify-start text-neutral-content text-left">',
      );
    });

    it("sets its text at the middle of the picture, or at the bottom with its padding (HH-6)", () => {
      const frame = (html: string) => /<section class="(site-hero [^"]+)"/.exec(html)?.[1] ?? "";

      // Middle: the frame as every Hero had it before HH-6.
      expect(frame(heroIn("background"))).toContain(
        "site-hero relative flex min-h-[28rem] items-center justify-center overflow-hidden",
      );
      expect(frame(heroIn("background", { textPlace: "middle" }))).toBe(
        frame(heroIn("background")),
      );
      // Bottom: the text at the frame's end, inside the section's padding, at either alignment.
      for (const alignment of ["left", "centre"]) {
        const bottom = frame(heroIn("background", { textPlace: "bottom", alignment }));
        expect(bottom).toContain("items-end justify-center");
        expect(bottom).not.toContain("items-center");
        expect(bottom).toMatch(/(^|\s)py-/);
      }
      // Only over its picture: the other layouts' frames are as they were.
      expect(frame(heroIn("split", { textPlace: "bottom" }))).toBe(frame(heroIn("split")));
    });

    it("sets its title and text at a reading width, or as wide as its content width, at most Wide's (#1631)", () => {
      // The class of the box holding its title, text and buttons.
      const copy = (html: string) => /<div class="([^"]*)"><h1/.exec(html)?.[1];
      const narrow = { centred: "mx-auto max-w-2xl", background: "max-w-xl", minimal: "max-w-xl" };

      for (const [layout, reading] of Object.entries(narrow)) {
        // Narrow: as every Hero's was, so a saved one draws as before.
        expect(copy(heroIn(layout))).toBe(reading);
        expect(heroIn(layout, { textWidth: "narrow" })).toBe(heroIn(layout));
        // Wide: the section's content width, at every content width, never wider than Wide's.
        for (const contentWidth of ["narrow", "medium", "wide", "full"]) {
          const wide = heroIn(layout, { textWidth: "wide", contentWidth });
          expect(copy(wide)).toBe(
            layout === "centred" ? "mx-auto w-full max-w-6xl" : "w-full max-w-6xl",
          );
          expect(wide).toBe(
            heroIn(layout, { contentWidth }).replace(
              `class="${reading}"><h1`,
              `class="${copy(wide)}"><h1`,
            ),
          );
        }
      }
      // Centred in Text only, Wide's box is centred in its row too, which is wider at Full.
      expect(
        copy(heroIn("minimal", { textWidth: "wide", contentWidth: "full", alignment: "centre" })),
      ).toBe("mx-auto w-full max-w-6xl");
      // Beside its picture, its text has half the row: Text width changes nothing there.
      expect(heroIn("split", { textWidth: "wide" })).toBe(heroIn("split"));
    });

    it("sets a left Hero's text at its row's left edge behind its picture, a centred one in the middle (#1658)", () => {
      // The row holding the box of its title, text and buttons, and that box.
      const row = (html: string) => /class="(hero-content relative [^"]*)"/.exec(html)?.[1];
      const copy = (html: string) => /<div class="([^"]*)"><h1/.exec(html)?.[1];

      for (const contentWidth of ["narrow", "medium", "wide", "full"]) {
        for (const textPlace of ["middle", "bottom"]) {
          for (const textWidth of ["narrow", "wide"]) {
            const props = { contentWidth, textPlace, textWidth };
            const left = heroIn("background", { ...props, alignment: "left" });
            // Left: the row spans the content width, its box at the start, not centred in it.
            expect(row(left)).toMatch(/ w-full justify-start /);
            expect(copy(left)).toBe(textWidth === "wide" ? "w-full max-w-6xl" : "max-w-xl");
            // Centre: as before, the box in the middle of a row as wide as it.
            const centre = heroIn("background", { ...props, alignment: "centre" });
            expect(row(centre)).not.toMatch(/w-full|justify-start/);
          }
        }
      }
      // The other layouts' rows are unchanged, on the left too (the helper's alignment).
      const anyRow = (html: string) => /class="(hero-content [^"]*)"/.exec(html)?.[1];
      expect(anyRow(heroIn("split"))).toBe(
        "hero-content max-w-[74rem] flex-col gap-10 lg:flex-row-reverse text-left",
      );
      expect(anyRow(heroIn("centred"))).toBe(
        "hero-content max-w-[74rem] flex-col gap-10 text-center",
      );
    });

    it("draws its Overlay at the strength and in the colour chosen, Strong Neutral when new (HH-3)", () => {
      const overlay = (html: string) => /class="absolute inset-0 (bg-[^"]+)"/.exec(html)?.[1];
      const text = (html: string) =>
        /hero-content relative max-w-\[74rem\] (?:w-full justify-start )?(\S+)/.exec(html)?.[1];

      const fresh = heroIn("background");
      expect(overlay(fresh)).toBe("bg-neutral/60");
      expect(text(fresh)).toBe("text-neutral-content");

      const light = heroIn("background", { overlay: "20", overlayColor: "base" });
      expect(overlay(light)).toBe("bg-base-100/20");
      // The text in the page's own colour, on the page's colour where there's no picture.
      expect(text(light)).toBe("text-base-content");
      expect(light).toContain("overflow-hidden bg-base-100");

      // None: no layer at all.
      const none = heroIn("background", { overlay: "0" });
      expect(overlay(none)).toBeUndefined();
      expect(none).toContain('class="hero-content relative');
    });

    it("draws a gradient over its picture and under its overlay, at its opacity (CT-12, CT-14)", () => {
      const html = heroIn("background", {
        lookGradientDirection: "toBottom",
        lookGradientFrom: "primary",
        lookGradientTo: "accent",
        lookGradientOpacity: "75",
      });
      const layer =
        '<div aria-hidden="true" class="absolute inset-0 bg-linear-to-b! from-primary! to-accent! opacity-75"></div>';

      expect(html).toContain(layer);
      expect(html.indexOf("</picture>")).toBeLessThan(html.indexOf(layer));
      expect(html.indexOf(layer)).toBeLessThan(html.indexOf("bg-neutral/60"));
      // Without a gradient, no layer.
      expect(heroIn("background")).not.toContain("aria-hidden");
    });

    it("centres a centred Text only Hero's box in its row, and leaves a left one at its edge (#1648)", () => {
      // The class of the box holding its title, text and buttons.
      const copy = (html: string) => /<div class="([^"]*)"><h1/.exec(html)?.[1];

      for (const contentWidth of ["narrow", "full"]) {
        // Centred, the box is centred as its words are: its title's middle is the page's, at
        // every height (Tall and Whole screen set it in a flex row).
        for (const height of ["fit", "tall", "screen"]) {
          expect(copy(heroIn("minimal", { alignment: "centre", contentWidth, height }))).toBe(
            "mx-auto max-w-xl",
          );
        }
        // On the left, it keeps the row's left edge, as before.
        expect(copy(heroIn("minimal", { alignment: "left", contentWidth }))).toBe("max-w-xl");
        // Behind the text, the row's flex centres the box already: unchanged.
        expect(copy(heroIn("background", { alignment: "centre", contentWidth }))).toBe("max-w-xl");
      }
    });

    it("shows text only, leaving out an image it was given", () => {
      const html = heroIn("minimal", { alignment: "centre", contentWidth: "narrow" });

      expect(html).not.toContain("<picture>");
      expect(html).toContain('<div class="mx-auto max-w-3xl text-center">');
      expect(html).toContain('<a class="btn btn-primary" href="about.html">About us</a>');
    });
  });

  it("renders a Text section: its title and formatted text in a readable column (2.6)", () => {
    const html = renderNodesToHtml(
      [
        {
          type: "TextSection",
          props: { id: "story", title: "Our story", text: "<p>Since 1998.</p><p>In Hightown.</p>" },
        },
      ],
      siteLibrary,
      context,
    );

    expect(html).toContain(
      '<div class="mx-auto max-w-3xl"><h2 class="font-heading text-h2">Our story</h2>',
    );
    expect(html).toContain("<p>Since 1998.</p><p>In Hightown.</p>");
  });

  it("puts Text + Image's image right or left, its text first in the page either way (2.6)", () => {
    const textImage = (variant: string) =>
      renderNodesToHtml(
        [
          {
            type: "TextImage",
            props: {
              id: "what",
              title: "What we bake",
              text: "<p>Bread.</p>",
              image: { mediaId: "hero" },
              variant,
            },
          },
        ],
        siteLibrary,
        context,
      );

    const right = textImage("imageRight");
    const left = textImage("imageLeft");

    expect(right.indexOf("<h2")).toBeLessThan(right.indexOf("<picture>"));
    expect(right).not.toContain("md:order-first");
    expect(left.indexOf("<h2")).toBeLessThan(left.indexOf("<picture>"));
    expect(left).toContain('<div class="md:order-first"><picture>');
    // The image's own alt text, as the section doesn't set one.
    expect(left).toContain('alt="Our bakery" loading="lazy"');
  });

  it("sets Text + Image's text in one readable column until it has an image (2.6)", () => {
    const html = renderNodesToHtml(
      [{ type: "TextImage", props: { id: "what", title: "What we bake", text: "<p>Bread.</p>" } }],
      siteLibrary,
      context,
    );

    expect(html).toContain('<div class="mx-auto max-w-3xl"><div><h2');
    expect(html).not.toContain("md:grid-cols-2");
    expect(html).not.toContain("<picture>");
  });

  it("draws a Call to action as a banner or with its button beside the text (2.6)", () => {
    const cta = (variant: string, buttonLabel = "Book a table") =>
      renderNodesToHtml(
        [
          {
            type: "CallToAction",
            props: {
              id: "cta",
              title: "Come and see us",
              text: "Open every day.",
              buttonLabel,
              buttonLink: "about",
              variant,
            },
          },
        ],
        siteLibrary,
        context,
      );

    expect(cta("banner")).toContain('<section class="site-cta bg-neutral text-neutral-content');
    expect(cta("banner")).toContain(
      '<a class="btn btn-primary btn-lg mt-8" href="about.html">Book a table</a>',
    );
    expect(cta("split")).toContain("md:flex-row md:items-center md:justify-between");
    expect(cta("split")).toContain(
      '<a class="btn btn-primary btn-lg shrink-0" href="about.html">Book a table</a>',
    );
    expect(cta("banner", "")).not.toContain("<a ");
  });

  it("leaves out the hero's image and button when they are not set", () => {
    const nodes: NodeDoc[] = [
      { type: "Hero", props: { id: "hero", title: "Hi", buttonLabel: "", image: "missing" } },
    ];

    const html = renderNodesToHtml(nodes, siteLibrary, EDITOR_RENDER_CONTEXT);

    expect(html).toContain("text-center");
    expect(html).not.toContain("<picture>");
    expect(html).not.toContain("btn");
  });

  it("renders an FAQ as native details elements", () => {
    const html = renderNodesToHtml(faqNodes, siteLibrary, context);

    expect(html).toContain('<h2 class="font-heading text-h2">Questions</h2>');
    expect(html).toContain(
      '<summary class="collapse-title font-semibold">Open on Sunday?</summary>',
    );
    expect(html).toContain('<div class="contents"><p>Yes, 9 to 5.</p></div>');
  });

  it("renders the footer and section paddings", () => {
    const html = renderNodesToHtml(
      [
        ...starterLayout("x").footer,
        {
          type: "Section",
          props: { id: "s", padding: { top: "l", bottom: "l" }, content: "not a list" },
        },
      ],
      siteLibrary,
      context,
    );

    expect(html).toContain(
      '<footer class="site-footer footer footer-center bg-base-200 p-8 text-base-content"><p>Thanks for visiting.</p></footer>',
    );
    expect(html).toContain("py-24");
  });

  it("puts an element's Advanced-mode classes, attributes and anchor on its root element", () => {
    const html = renderNodesToHtml(
      [
        {
          type: "Heading",
          props: {
            id: "h",
            text: "Prices",
            size: "medium",
            advanced: { className: "shadow-lg", anchorId: "prices", attributes: { role: "note" } },
          },
        },
      ],
      siteLibrary,
      context,
    );

    expect(html).toBe(
      '<h2 class="site-heading font-heading text-h2 shadow-lg" role="note" id="prices">Prices</h2>',
    );
  });

  it("keeps an embed's own address and name whatever its Advanced attributes say (#650)", () => {
    const html = renderNodesToHtml(
      [
        {
          type: "EmbedVideo",
          props: {
            id: "v",
            address: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
            advanced: {
              attributes: { "data-src": "https://player.vimeo.com/video/1", "data-title": "x" },
            },
          },
        },
      ],
      siteLibrary,
      context,
    );

    // The embed script reads the frame's, which an Advanced attribute (on the element's root)
    // never reaches.
    expect(html).toMatch(
      /data-wf-embed="" data-src="https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ" data-title="Video"/,
    );
  });

  it("renders a Section on reversed colours as a band across the page, its column inside (2.4)", () => {
    const section = (props: Record<string, unknown>): NodeDoc => ({
      type: "Section",
      props: { id: "s", colors: "inverse", content: [], ...props },
    });

    expect(renderNodesToHtml([section({ contentWidth: "medium" })], siteLibrary, context)).toBe(
      '<section class="site-section px-4 py-16" data-theme="wf_inverse"><div class="mx-auto max-w-4xl space-y-6"></div></section>',
    );
    expect(renderNodesToHtml([section({ contentWidth: "full" })], siteLibrary, context)).toBe(
      '<section class="site-section px-4 py-16" data-theme="wf_inverse"><div class="mx-auto max-w-none space-y-6"></div></section>',
    );
  });

  it("renders a section's per-device padding and gap, mobile first, and its full width", () => {
    const html = renderNodesToHtml(
      [
        {
          type: "Section",
          props: {
            id: "s",
            padding: {
              $responsive: {
                desktop: { top: "l", bottom: "l" },
                mobile: { top: "s", bottom: "s" },
              },
            },
            gap: { $responsive: { desktop: "medium", tablet: "none" } },
            contentWidth: "full",
            content: [],
          },
        },
      ],
      siteLibrary,
      context,
    );

    expect(html).toBe(
      '<section class="site-section px-4 py-8 md:py-24"><div class="mx-auto max-w-none space-y-0 lg:space-y-6"></div></section>',
    );
  });

  it("renders the padding and margin set per side (1.32)", () => {
    const margin = { $responsive: { desktop: { top: "s" }, mobile: { top: "xl" } } };
    const html = renderNodesToHtml(
      [
        {
          type: "Hero",
          props: { id: "h", title: "T", padding: { left: "none", top: "xl" }, margin },
        },
        {
          type: "Section",
          props: {
            id: "s",
            padding: { top: "none", right: "s", bottom: "none", left: "s" },
            margin: { bottom: "l" },
            content: [
              { type: "Heading", props: { id: "t", text: "Hi", size: "small", margin } },
              { type: "Text", props: { id: "x", text: "<p>a</p>", margin: { bottom: "m" } } },
              { type: "Faq", props: { id: "f", title: "Q", margin: { top: "s", bottom: "s" } } },
            ],
          },
        },
      ],
      siteLibrary,
      context,
    );

    expect(html).toContain(
      '<section class="site-hero hero bg-base-200 pl-0 pr-4 pt-32 pb-16 max-md:mt-24 md:mt-4">',
    );
    expect(html).toContain(
      '<section class="site-section px-8 py-0 mb-16"><div class="mx-auto max-w-6xl space-y-6">',
    );
    expect(html).toContain(
      '<h3 class="site-heading font-heading text-h3 max-md:mt-24 md:mt-4">Hi</h3>',
    );
    expect(html).toContain(
      '<div class="site-text text-body [&amp;_a:not(.btn)]:[text-decoration-line:var(--wf-link-decoration,underline)] [&amp;_a:not(.btn):hover]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn):focus-visible]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn)]:[color:var(--wf-link-color,currentColor)] [&amp;_p+p]:mt-4 [&amp;_ol]:my-3 [&amp;_ol]:list-decimal [&amp;_ol]:pl-6 [&amp;_ul]:my-3 [&amp;_ul]:list-disc [&amp;_ul]:pl-6 mb-8">',
    );
    // An FAQ is a section like the others (2.19): its own padding, its margin set.
    expect(html).toContain('<section class="site-faq bg-base-100 px-4 py-16 my-4">');
  });

  describe("the Carousel (2.10)", () => {
    const carouselHtml = (props: Record<string, unknown> = {}) =>
      renderNodesToHtml(
        [
          {
            type: "Carousel",
            props: {
              id: "carousel",
              label: "What customers say",
              slides: [
                {
                  type: "CarouselSlide",
                  props: {
                    id: "s1",
                    text: "The best sourdough in town.",
                    name: "Sam",
                    image: { mediaId: "hero" },
                  },
                },
                { type: "CarouselSlide", props: { id: "s2", text: "Lovely cakes.", name: "Ana" } },
              ],
              ...props,
            },
          },
        ],
        siteLibrary,
        context,
      );

    it("asks for its section's width for Images, and for a small photo's in the other layouts (#2811)", () => {
      const sizesIn = (variant: string, contentWidth: string) => {
        const slides = [
          { type: "CarouselSlide", props: { id: "s1", text: "", image: { mediaId: "hero" } } },
        ];
        const html = renderNodesToHtml(
          [
            {
              type: "Section",
              props: {
                id: "section",
                contentWidth,
                content: [{ type: "Carousel", props: { id: "carousel", variant, slides } }],
              },
            },
          ],
          siteLibrary,
          context,
        );
        return /<img[^>]*?sizes="([^"]*)"/.exec(html)?.[1];
      };
      expect(sizesIn("images", "wide")).toBe(
        "(min-width: 1024px) 1152px, (min-width: 768px) 100vw, 100vw",
      );
      expect(sizesIn("images", "full")).toBe(
        "(min-width: 1024px) 100vw, (min-width: 768px) 100vw, 100vw",
      );
      expect(sizesIn("testimonials", "wide")).toMatch(/^\d+px$/);
      expect(sizesIn("logos", "full")).toMatch(/^\d+px$/);
    });

    it("shows a picture cropped in Media at the Images layout's shape on the canvas, not its own (#2811)", () => {
      const cropped = { ...heroImage, aspectRatio: "1 / 1" };
      const styleIn = (variant: string) => {
        const slides = [
          { type: "CarouselSlide", props: { id: "s1", text: "", image: { mediaId: "hero" } } },
        ];
        const html = renderNodesToHtml(
          [{ type: "Carousel", props: { id: "carousel", variant, slides } }],
          siteLibrary,
          { ...context, image: () => cropped },
        );
        return /<img[^>]*?style="([^"]*)"/.exec(html)?.[1] ?? "";
      };
      // An inline aspect-ratio would beat the layout's 16:9 class.
      expect(styleIn("images")).not.toMatch(/(^|;)aspect-ratio:/);
      // A logo keeps its own shape, so its crop's.
      expect(styleIn("logos")).toMatch(/(^|;)aspect-ratio:1 \/ 1/);
    });

    it("keeps the attributes its script reads, and its name, over Advanced ones (#650)", () => {
      const rootOf = (html: string) => html.slice(0, html.indexOf(">"));
      const own = rootOf(carouselHtml({ autoplay: true }));
      const root = rootOf(
        carouselHtml({
          autoplay: true,
          advanced: {
            attributes: {
              "data-interval": "1",
              "data-slide-of": "Pwned",
              "aria-label": "Other",
              "data-track": "hero",
            },
          },
        }),
      );

      expect(own).toContain('data-interval="7000"');
      // An attribute the Carousel doesn't write is still added.
      expect(root).toBe(`${own} data-track="hero"`);
    });

    it("is a named region of slides that scroll and snap without the script", () => {
      const html = carouselHtml({ variant: "testimonials" });

      expect(html).toContain(
        'aria-roledescription="carousel" aria-label="What customers say" data-layout="testimonials" data-wf-carousel=""',
      );
      expect(html).toMatch(/<section class="site-carousel group\/carousel/);
      // The keyboard reaches the strip, so it scrolls without the script too.
      expect(html).toMatch(
        /class="[^"]*snap-x snap-mandatory[^"]*overflow-x-auto[^"]*" data-wf-carousel-track="" role="group" aria-label="Slides" tabindex="0"/,
      );
      // Each slide a <div>, which the script names "slide, 2 of 5", round its figure: a figure
      // with a caption may not take that role (#1156).
      expect(html.match(/<div class="site-carousel-slide[^"]*"><figure /g)).toHaveLength(2);
      expect(html).toContain("<figcaption");
      expect(html).toContain("The best sourdough in town.");
      // The slide's photo, with its own alt text.
      expect(html).toContain('alt="Our bakery"');
    });

    it("hides its buttons until the script shows them, with no stop button unless it plays", () => {
      const still = carouselHtml();
      const playing = carouselHtml({ autoplay: true, interval: "5" });

      expect(still).toMatch(/data-wf-carousel-controls="" hidden=""/);
      expect(still).toContain('aria-label="Previous slide"');
      expect(still).toContain('aria-label="Next slide"');
      expect(still).not.toContain("data-wf-carousel-play");
      expect(still).not.toContain("data-interval");
      expect(playing).toContain('data-interval="5000"');
      // The stop button comes before the others (APG).
      expect(playing.indexOf("data-wf-carousel-play")).toBeLessThan(
        playing.indexOf("data-wf-carousel-previous"),
      );
      expect(playing).toContain('data-label-start="Play the slides"');
    });

    it("is named even with its name left empty: a nameless region is no landmark", () => {
      expect(carouselHtml({ label: "  " })).toContain('aria-label="Highlights"');
    });

    it("gives the script the words it names slides with", () => {
      const html = carouselHtml();

      expect(html).toContain('data-slide-label="slide" data-slide-of="{n} of {total}"');
      expect(html).toContain('aria-live="polite"');
    });
  });

  describe("the Gallery (2.7a)", () => {
    const galleryHtml = (props: Record<string, unknown> = {}) =>
      renderNodesToHtml(
        [
          {
            type: "Gallery",
            props: {
              id: "gallery",
              title: "Our work",
              images: [
                {
                  type: "GalleryImage",
                  props: { id: "g1", image: { mediaId: "hero" }, caption: "The shop" },
                },
                { type: "GalleryImage", props: { id: "g2", caption: "" } },
              ],
              ...props,
            },
          },
        ],
        siteLibrary,
        context,
      );

    it("holds its images in an element of their own, laid out as its layout says", () => {
      // The slot's own element, as Puck's drop zone holds them on the canvas.
      expect(galleryHtml()).toMatch(
        /<div class="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 [^"]*"><figure class="site-gallery-image/,
      );
      // Natural shapes three across, as every one made before #1531 is (format 24's migration):
      // the classes it had.
      expect(galleryHtml({ variant: "masonry", across: "3" })).toContain(
        '<div class="columns-2 gap-4 md:columns-3 [&amp;&gt;*]:mb-4 [&amp;&gt;*]:break-inside-avoid">',
      );
      // A new one is four across, as Grid is.
      expect(galleryHtml({ variant: "masonry" })).toContain(
        '<div class="columns-2 gap-4 md:columns-3 lg:columns-4 [&amp;&gt;*]:mb-4 [&amp;&gt;*]:break-inside-avoid">',
      );
      expect(galleryHtml({ variant: "featured" })).toContain(
        '<div class="grid grid-cols-2 gap-4 md:grid-cols-4 [&amp;_img]:aspect-square [&amp;_img]:h-full [&amp;_img]:object-cover [&amp;&gt;*:first-child]:col-span-2 [&amp;&gt;*:first-child]:row-span-2">',
      );
    });

    it("lays out two to six across, cut to one shape, with the space asked for (#1531)", () => {
      expect(galleryHtml({ across: "6", shape: "portrait", gap: "medium" })).toContain(
        '<div class="grid grid-cols-2 gap-8 md:grid-cols-3 lg:grid-cols-6 [&amp;_img]:aspect-3/4 [&amp;_img]:h-full [&amp;_img]:object-cover">',
      );
      expect(galleryHtml({ across: "2", shape: "wide", gap: "none" })).toContain(
        '<div class="grid grid-cols-2 gap-0 [&amp;_img]:aspect-video [&amp;_img]:h-full [&amp;_img]:object-cover">',
      );
      // Natural shapes keeps each image's own shape, whatever Shape says.
      expect(
        galleryHtml({ variant: "masonry", across: "5", shape: "wide", gap: "medium" }),
      ).toContain(
        '<div class="columns-2 gap-8 md:columns-3 lg:columns-5 [&amp;&gt;*]:mb-8 [&amp;&gt;*]:break-inside-avoid">',
      );
      // Never more than two on a phone, nor three on a tablet, in a grid or columns.
      for (const across of ["2", "3", "4", "5", "6"]) {
        const html = galleryHtml({ across });
        expect(html).not.toMatch(/ grid-cols-[3-6]/);
        expect(html).not.toMatch(/md:grid-cols-[4-6]/);
        const masonry = galleryHtml({ variant: "masonry", across });
        expect(masonry).not.toMatch(/"columns-[3-6]/);
        expect(masonry).not.toMatch(/md:columns-[4-6]/);
        // The first image large: two on a phone, and three on a tablet but at four across, where
        // it keeps the four it always had (the field's help says so).
        const featured = galleryHtml({ variant: "featured", across });
        expect(featured).not.toMatch(/ grid-cols-[3-6]/);
        expect(featured).not.toMatch(across === "4" ? /md:grid-cols-[5-6]/ : /md:grid-cols-[4-6]/);
      }
      expect(galleryHtml({ variant: "featured" })).toContain("md:grid-cols-4");
    });

    it("cuts a cropped image to its shape on the canvas, not the crop's, but in columns (#1531)", () => {
      const cropped: RenderContext = {
        ...context,
        image: (id) => (id === "hero" ? { ...heroImage, aspectRatio: "16 / 9" } : null),
      };
      const canvas = (variant: string) =>
        renderNodesToHtml(
          [
            {
              type: "Gallery",
              props: {
                id: "gallery",
                variant,
                images: [{ type: "GalleryImage", props: { id: "g1", image: { mediaId: "hero" } } }],
              },
            },
          ],
          siteLibrary,
          cropped,
        );
      // In a grid the Gallery's shape classes cut it: the crop is no inline shape to beat them.
      for (const variant of ["grid", "featured"]) {
        expect(canvas(variant)).toContain('style="object-position:30% 50%;--picture-ratio:16 / 9"');
      }
      // Natural shapes keeps each image's own shape: the crop's.
      expect(canvas("masonry")).toContain(
        'style="object-position:30% 50%;aspect-ratio:16 / 9;object-fit:cover"',
      );
    });

    /** `props`' Gallery with a picture `width` × `height`, and every `<img>` tag it draws. */
    const picturesOf = (width: number, height: number, props: Record<string, unknown> = {}) =>
      renderNodesToHtml(
        [
          {
            type: "Gallery",
            props: {
              id: "gallery",
              images: ["a", "b"].map((id) => ({
                type: "GalleryImage",
                props: { id, image: { mediaId: id }, caption: "" },
              })),
              ...props,
            },
          },
        ],
        siteLibrary,
        {
          ...context,
          image: () => ({
            ...heroImage,
            width,
            height,
            windowWide: {
              ...heroImage,
              fallback: { type: "image/jpeg", srcset: "assets/img/hero-2560.jpg 2560w" },
            },
          }),
        },
      ).match(/<img[^>]*>/g) ?? [];

    describe("in a Row (#1667)", () => {
      /** A Row of `count` images found, after `props`. */
      const row = (count: number, props: Record<string, unknown> = {}, on = context) =>
        renderNodesToHtml(
          [
            {
              type: "Gallery",
              props: {
                id: "gallery",
                title: "Our work",
                variant: "row",
                images: Array.from({ length: count }, (_, at) => ({
                  type: "GalleryImage",
                  props: { id: `g${at}`, image: { mediaId: "hero" }, caption: "" },
                })),
                ...props,
              },
            },
          ],
          siteLibrary,
          { ...on, image: () => ({ ...heroImage, width: 640, height: 640 }) },
        );
      const sizes = (html: string) => /<img[^>]* sizes="([^"]*)"/.exec(html)?.[1];

      it("is a carousel moving one image at a time, the images its strip's own children", () => {
        const html = row(5, { gap: "medium", shape: "portrait", across: "5" });
        expect(html).toContain('data-wf-carousel-step="item"');
        expect(html).toMatch(
          /<div [^>]*class="[^"]*wf-picture-strip \[--wf-across:2\] md:\[--wf-across:3\] lg:\[--wf-across:5\] \[--wf-gap:8\] gap-8 \[&amp;_img\]:aspect-3\/4[^"]*"[^>]*><div class="site-gallery-slide"><figure class="site-gallery-image/,
        );
        // The script names the slide, not the figure, whose caption is its name (#1156).
        expect(html.match(/<div class="site-gallery-slide"><figure /g)).toHaveLength(5);
        expect(row(5, { variant: "grid" })).not.toContain("site-gallery-slide");
        expect(html).toContain('aria-label="Our work"');
        // Without a title it's still named.
        expect(row(5, { title: "" })).toContain('aria-label="Gallery"');
      });

      it("asks for narrower files only where a part of the next one shows", () => {
        // Four go across a wide page, three a tablet, two a phone: with four, only the wide page
        // shows them all.
        expect(sizes(row(4))).toBe(
          "(min-width: 1024px) min(288px, 25vw), (min-width: 768px) 31vw, 44vw",
        );
        expect(sizes(row(5))).toBe(
          "(min-width: 1024px) min(271px, 24vw), (min-width: 768px) 31vw, 44vw",
        );
        // One hidden isn't written, so it isn't counted.
        const images = Array.from({ length: 5 }, (_, at) => ({
          type: "GalleryImage",
          props: {
            id: `g${at}`,
            image: { mediaId: "hero" },
            ...(at === 0 ? { hidden: true } : {}),
          },
        }));
        expect(sizes(row(5, { images }))).toBe(sizes(row(4)));
      });

      it("draws a link's ring inside its image, where the strip can't cut it", () => {
        const ring = /<a [^>]*class="([^"]*)"/;
        expect(ring.exec(row(3))?.[1]).toContain(RING_INSIDE_CLASS);
        expect(ring.exec(row(3, { variant: "grid" }))?.[1]).not.toContain(RING_INSIDE_CLASS);
      });

      it("scrolls in the slot's own element on the canvas, settling on no image", () => {
        const html = row(5, {}, { ...context, emptyImage: () => "" });
        const strip = /<div class="([^"]*wf-picture-strip[^"]*)"/.exec(html)?.[1] ?? "";
        expect(strip.split(" ")).toEqual(expect.arrayContaining(["flex", "overflow-x-auto"]));
        expect(strip).not.toContain("snap-");
      });

      it("loads the carousel's script, only in a Row, and the lightbox where an image opens larger", () => {
        const scripts = (values: Record<string, unknown>) => {
          const { behaviours } = siteLibrary.components.Gallery ?? {};
          return typeof behaviours === "function" ? behaviours(values as never) : behaviours;
        };
        const images = (link?: unknown) => [
          { type: "GalleryImage", props: { id: "a", image: { mediaId: "hero" }, link } },
        ];
        expect(scripts({ variant: "grid", images: images() })).toEqual(["lightbox"]);
        expect(scripts({ variant: "row", images: images() })).toEqual(["lightbox", "carousel"]);
        expect(
          scripts({ variant: "row", images: images({ kind: "url", href: "https://example.com" }) }),
        ).toEqual(["carousel"]);
      });
    });

    it("shows its text under the title only when asked (#1667)", () => {
      const text = "<p>From the last year.</p>";
      expect(galleryHtml({ text })).not.toContain("From the last year.");
      const shown = galleryHtml({ text, showText: true });
      expect(shown.indexOf("From the last year.")).toBeGreaterThan(shown.indexOf("Our work"));
      expect(shown.indexOf("From the last year.")).toBeLessThan(shown.indexOf("<figure"));
    });

    it("asks for images as wide as it shows them, by how many go across (#1531, #2811)", () => {
      // A share of the section's content width, and never more than that share of the window.
      expect(picturesOf(640, 640)[0]).toContain(
        'sizes="(min-width: 1024px) min(288px, 25vw), (min-width: 768px) 33vw, 50vw"',
      );
      expect(picturesOf(640, 640, { across: "6" })[0]).toContain(
        'sizes="(min-width: 1024px) min(192px, 17vw), (min-width: 768px) 33vw, 50vw"',
      );
      expect(picturesOf(640, 640, { across: "2", contentWidth: "full" })[0]).toContain(
        'sizes="(min-width: 1024px) 50vw, (min-width: 768px) 50vw, 50vw"',
      );
    });

    it("asks for more of a picture its shape cuts the sides off, never in Natural shapes (#2811)", () => {
      // Twice as wide as high: cut square, the whole of it is two squares wide.
      expect(picturesOf(640, 320)[0]).toContain(
        'sizes="(min-width: 1024px) min(576px, 50vw), (min-width: 768px) 66vw, 100vw"',
      );
      expect(picturesOf(640, 320, { shape: "wide" })[0]).toContain("min(324px, 29vw)");
      expect(picturesOf(640, 320, { variant: "masonry" })[0]).toContain("min(288px, 25vw)");
      // One higher than its shape loses its top and bottom, so it shows as wide as its column.
      expect(picturesOf(320, 640)[0]).toContain("min(288px, 25vw)");
    });

    it("offers the window's file only to a first image as wide as the window (#2812)", () => {
      const across = { variant: "featured", across: "2" };
      const offers = (props: Record<string, unknown>) =>
        picturesOf(640, 640, props).map((img) => img.includes("hero-2560.jpg"));
      expect(offers({ ...across, contentWidth: "full" })).toEqual([true, false]);
      expect(offers({ ...across, contentWidth: "wide" })).toEqual([false, false]);
      expect(offers({ ...across, across: "3", contentWidth: "full" })).toEqual([false, false]);
      expect(offers({ variant: "grid", across: "2", contentWidth: "full" })).toEqual([
        false,
        false,
      ]);
    });

    describe("the first image large's first image (#2025)", () => {
      // Three images found, "a" to "c"; any other isn't. Each image's `sizes`, from its `<img>`.
      const found: RenderContext = {
        ...context,
        // Square, as the Gallery's shape is: none of it is cut off.
        image: (id) => (["a", "b", "c"].includes(id) ? { ...heroImage, height: 640 } : null),
      };
      const image = (id: string, props: Record<string, unknown> = {}) => ({
        type: "GalleryImage",
        props: { id, image: { mediaId: id }, caption: "", ...props },
      });
      const sizesIn = (
        images: readonly Record<string, unknown>[],
        props: Record<string, unknown> = {},
      ) =>
        [
          ...renderNodesToHtml(
            [{ type: "Gallery", props: { id: "gallery", variant: "featured", images, ...props } }],
            siteLibrary,
            found,
          ).matchAll(/<img[^>]*?sizes="([^"]*)"/g),
        ].map((match) => match[1]);
      const sizes = (wide: number, tablet: number, phone: number) =>
        `(min-width: 1024px) ${wide}vw, (min-width: 768px) ${tablet}vw, ${phone}vw`;
      const full = { contentWidth: "full" };

      it("asks for the first image two columns wide, and the rest one, as each count shows them", () => {
        const three = [image("a"), image("b"), image("c")];
        // Each count: the first's, then the rest's. Four across keeps four on a tablet.
        const expected: Record<string, readonly [string, string]> = {
          "2": [sizes(100, 100, 100), sizes(50, 50, 50)],
          "3": [sizes(67, 67, 100), sizes(33, 33, 50)],
          "4": [sizes(50, 50, 100), sizes(25, 25, 50)],
          "5": [sizes(40, 67, 100), sizes(20, 33, 50)],
          "6": [sizes(33, 67, 100), sizes(17, 33, 50)],
        };
        for (const [across, [first, rest]] of Object.entries(expected)) {
          expect(sizesIn(three, { across, ...full })).toEqual([first, rest, rest]);
        }
      });

      it("hands first to the next image when one is hidden in Layers, not chosen or not found", () => {
        const two = sizes(50, 50, 100);
        const one = sizes(25, 25, 50);
        expect(sizesIn([image("a", { hidden: true }), image("b"), image("c")], full)).toEqual([
          two,
          one,
        ]);
        expect(
          sizesIn([{ type: "GalleryImage", props: { id: "x", caption: "" } }, image("b")], full),
        ).toEqual([two]);
        expect(sizesIn([image("missing"), image("b"), image("c")], full)).toEqual([two, one]);
        expect(sizesIn([image("missing")])).toEqual([]);
      });

      it("asks the same for a linked first image, which the grid makes large as well", () => {
        const linked = image("a", { link: { kind: "url", url: "https://example.com" } });
        expect(sizesIn([linked, image("b")], full)).toEqual([
          sizes(50, 50, 100),
          sizes(25, 25, 50),
        ]);
      });

      it("leaves a Grid's and Natural shapes' first image as wide as the rest", () => {
        const one = sizes(25, 33, 50);
        for (const variant of ["grid", "masonry"]) {
          expect(sizesIn([image("a"), image("b")], { variant, ...full })).toEqual([one, one]);
        }
      });
    });

    it("sends a picture with a link of its own there, named by its alt text, out of the larger view (CP-2)", () => {
      const html = renderNodesToHtml(
        [
          {
            type: "Gallery",
            props: {
              id: "gallery",
              title: "Our work",
              images: [
                {
                  type: "GalleryImage",
                  props: {
                    id: "g1",
                    image: { mediaId: "hero" },
                    caption: "The shop",
                    link: { kind: "page", pageId: "shop" },
                  },
                },
                {
                  type: "GalleryImage",
                  props: { id: "g2", image: { mediaId: "hero" }, caption: "Again" },
                },
              ],
            },
          },
        ],
        siteLibrary,
        context,
      );

      expect(html).toMatch(/<a href="shop\.html"[^>]*><picture>/);
      // Named by the picture's alt text, never "Open larger".
      expect(html).not.toMatch(/<a href="shop\.html"[^>]*aria-label/);
      // Only the unlinked one is in the larger view's set.
      expect(html.match(/data-wf-lightbox-item/g)).toHaveLength(1);
    });

    it("names a linked picture without alt text by its caption, as its Open larger link was", () => {
      const linkedHtml = (caption: string) =>
        renderNodesToHtml(
          [
            {
              type: "GalleryImage",
              props: {
                id: "g1",
                image: { mediaId: "hero", alt: "" },
                caption,
                link: { kind: "page", pageId: "shop" },
              },
            },
          ],
          siteLibrary,
          context,
        );
      expect(linkedHtml("Our oven")).toMatch(/<a href="shop\.html"[^>]*aria-label="Our oven"/);
      // With neither it has no name, as an Image's link: Site Check names it.
      expect(linkedHtml("")).not.toMatch(/<a href="shop\.html"[^>]*aria-label/);
    });

    it("links each image to its largest file, named for what it opens", () => {
      const html = galleryHtml();

      expect(html).toContain(
        '<a href="assets/img/hero-640.jpg" class="block wf-ring rounded-box" aria-label="Open larger: Our bakery" data-wf-lightbox-item="">',
      );
      expect(html).toContain('<figcaption class="text-sm empty:hidden">The shop</figcaption>');
      expect(html.match(/data-wf-lightbox-item/g)).toHaveLength(1);
    });

    it("exports nothing for an image not chosen yet, and shows a space for it on the canvas (#404)", () => {
      const exported = galleryHtml();
      const onCanvas = renderNodesToHtml(
        [{ type: "GalleryImage", props: { id: "g2", caption: "" } }],
        siteLibrary,
        { ...context, emptyImage: () => "" },
      );

      expect(exported.match(/class="site-gallery-image/g)).toHaveLength(1);
      expect(exported).not.toContain("rounded-box bg-base-200");
      expect(onCanvas).toContain(
        '<div class="aspect-square w-full rounded-box bg-base-200"></div>',
      );
    });

    it("names an image's link by its caption, else as an image, when its alt text is empty", () => {
      const named = (props: Record<string, unknown>) =>
        renderNodesToHtml(
          [
            {
              type: "GalleryImage",
              props: { id: "i", image: { mediaId: "hero", alt: "" }, ...props },
            },
          ],
          siteLibrary,
          context,
        );

      // A decorative image (empty alt) inside a link would leave the link nameless.
      expect(named({ caption: "Our oven" })).toContain('aria-label="Open larger: Our oven"');
      expect(named({ caption: "" })).toContain('aria-label="Open larger: image"');
      expect(named({ caption: "" })).toContain('alt=""');
    });

    it("always has its lightbox and its script: every image opens larger", () => {
      const html = galleryHtml();

      expect(html).toMatch(
        /^<section class="site-gallery bg-base-100 px-4 py-16" data-wf-gallery="">/,
      );
      expect(html).toContain('<dialog class="modal" aria-label="Image viewer" data-wf-lightbox=""');
      // Its picture empty until one is opened, as an `<img>` needs a `src` (#1924), the image's
      // look set on it.
      expect(html).toContain("[&amp;_img]:touch-pan-y [&amp;_img]:rounded-box");
      expect(html).toMatch(/<picture class="[^"]*" data-wf-lightbox-picture=""><\/picture>/);
      expect(html.slice(html.indexOf("<dialog"))).not.toContain("<img");
      expect(html).toContain('aria-label="Close"');
      const gallery = (images: readonly Record<string, unknown>[]): NodeDoc => ({
        type: "Gallery",
        props: {
          id: "g",
          images: images.map((props, at) => ({
            type: "GalleryImage",
            props: { id: `g${at}`, image: { mediaId: "hero" }, ...props },
          })),
        },
      });
      expect(behavioursUsedBy([gallery([{}])], siteLibrary)).toEqual(["lightbox"]);
      expect(
        behavioursUsedBy([gallery([{ link: { kind: "page", pageId: "shop" } }, {}])], siteLibrary),
      ).toEqual(["lightbox"]);
    });

    it("loads no lightbox when no image opens larger: each linked, or none chosen (#1531)", () => {
      const linked = { kind: "page", pageId: "shop" };
      const allLinked: NodeDoc = {
        type: "Gallery",
        props: {
          id: "g",
          images: [
            { type: "GalleryImage", props: { id: "g1", image: { mediaId: "hero" }, link: linked } },
            // An image not chosen yet exports nothing, so opens nothing.
            { type: "GalleryImage", props: { id: "g2", caption: "" } },
          ],
        },
      };
      expect(behavioursUsedBy([allLinked], siteLibrary)).toEqual([]);
      expect(renderNodesToHtml([allLinked], siteLibrary, context)).not.toContain(
        "data-wf-lightbox=",
      );
      expect(behavioursUsedBy([{ type: "Gallery", props: { id: "g" } }], siteLibrary)).toEqual([]);
    });
  });

  it("leaves out a component type the library lacks, and what it holds, telling of it (#2158)", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Section",
        props: {
          id: "s",
          content: [
            {
              type: "NoSuchComponent",
              props: { id: "c", content: [{ type: "Heading", props: { id: "in", text: "Held" } }] },
            },
            { type: "Heading", props: { id: "h", text: "Still drawn" } },
          ],
        },
      },
    ];
    const html = renderNodesToHtml(nodes, siteLibrary, context);

    expect(html).toContain("Still drawn");
    expect(html).not.toContain("Held");
    const visited: string[] = [];
    walkNodes(nodes, siteLibrary, (node) => visited.push(node.props.id));
    expect(visited).toEqual(["s", "h"]);
  });
});

describe("tree helpers", () => {
  it("walkNodes visits nodes in document order, including slots", () => {
    const types: string[] = [];
    walkNodes([...starterPage().content, ...faqNodes], siteLibrary, (node) =>
      types.push(node.type),
    );

    expect(types).toEqual(["Section", "Heading", "Text", "Faq", "FaqItem"]);
  });

  it("uses the image's own alt text when the placement has none (G15)", () => {
    const html = renderNodesToHtml(
      [{ type: "Hero", props: { id: "hero", title: "Fresh bread", image: { mediaId: "hero" } } }],
      siteLibrary,
      context,
    );

    expect(html).toContain('alt="Our bakery"');
  });

  it("renders a link field's value, opening a new tab safely (F-ED-18)", () => {
    const hero = (buttonLink: unknown): NodeDoc => ({
      type: "Hero",
      props: { id: "h", title: "Hi", buttonLabel: "Go", buttonLink },
    });
    const render = (link: unknown) => renderNodesToHtml([hero(link)], siteLibrary, context);

    expect(render({ kind: "page", pageId: "about" })).toContain('href="about.html"');
    expect(render({ kind: "page", pageId: "about", newTab: true })).toContain(
      'href="about.html" target="_blank" rel="noopener"',
    );
    // A page path typed before link fields. No link at all leaves the button out, never a link to
    // `#` (#1256).
    expect(render("about")).toContain('href="about.html"');
    expect(render(undefined)).not.toContain("<a");
    expect(render(undefined)).not.toContain("Go");
  });

  it("documentsLinkedBy finds the documents link fields and rich text point to (1.28)", () => {
    const nodes: NodeDoc[] = [
      { type: "Text", props: { id: "t", text: '<p><a href="webforge:file/menu">Menu</a></p>' } },
      { type: "Hero", props: { id: "a", buttonLink: { kind: "file", mediaId: "prices" } } },
      { type: "Hero", props: { id: "b", buttonLink: { kind: "url", href: "https://a.b" } } },
      // Not a link field: a document id elsewhere isn't a link.
      { type: "Hero", props: { id: "c", image: { mediaId: "menu" } } },
    ];

    expect([...documentsLinkedBy(nodes, siteLibrary)]).toEqual(["menu", "prices"]);
  });

  it("mediaUsedBy finds media ids in media fields only", () => {
    const nodes: NodeDoc[] = [
      { type: "Hero", props: { id: "a", image: { mediaId: "hero" }, title: "hero2" } },
      { type: "Hero", props: { id: "b", image: "old-style id" } },
      { type: "Hero", props: { id: "c" } },
    ];

    expect([...mediaUsedBy(nodes, siteLibrary)]).toEqual(["hero"]);
  });

  it("leaves out the pictures and files of fields a layout doesn't use: a Text only Hero's (#670)", () => {
    const nodes: NodeDoc[] = [
      { type: "Hero", props: { id: "a", variant: "minimal", image: { mediaId: "unused" } } },
      { type: "Hero", props: { id: "b", variant: "split", image: { mediaId: "shown" } } },
    ];

    expect([...mediaUsedBy(nodes, siteLibrary)]).toEqual(["shown"]);
  });

  it("leaves a copy of a shared section hidden in Layers out of the export (F-ED-12, F-ED-23)", () => {
    const id = "shared-hours" as SharedSectionId;
    const section: NodeDoc = {
      type: "Section",
      props: { id: "s", content: [{ type: "Heading", props: { id: "h", text: "Opening hours" } }] },
    };
    const shared = { [id]: { id, name: "Hours", section } };
    const copy = (copyId: string, hidden: boolean): NodeDoc => ({
      type: SHARED_COPY_TYPE,
      props: { id: copyId, sharedSectionId: id, ...(hidden ? { hidden } : {}) },
    });

    const html = renderNodesToHtml(
      expandSharedCopies([copy("c1", true), copy("c2", false)], shared),
      siteLibrary,
      context,
    );

    expect(html.match(/Opening hours/g)).toHaveLength(1);
  });

  it("leaves hidden nodes, and everything in them, out of the export (F-ED-12)", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Section",
        props: {
          id: "s",
          content: [
            { type: "Heading", props: { id: "shown", text: "Shown" } },
            { type: "Heading", props: { id: "gone", text: "Hidden heading", hidden: true } },
          ],
        },
      },
      {
        type: "Hero",
        props: { id: "hero", title: "Hidden hero", image: { mediaId: "hero" }, hidden: true },
      },
      { type: "Section", props: { id: "s2", hidden: true, content: starterLayout("x").header } },
      // A hidden node isn't rendered, so its unknown type doesn't fail the build either.
      { type: "Gone", props: { id: "old", hidden: true } },
    ];

    const html = renderNodesToHtml(nodes, siteLibrary, context);

    expect(html).toContain("Shown");
    expect(html).not.toContain("Hidden heading");
    expect(html).not.toContain("Hidden hero");
    expect(html).not.toContain("hero-640");
    expect([...mediaUsedBy(nodes, siteLibrary)]).toEqual([]);
    expect(behavioursUsedBy(nodes, siteLibrary)).toEqual([]);
    const visited: string[] = [];
    walkNodes(nodes, siteLibrary, (node) => visited.push(node.props.id));
    expect(visited).toEqual(["s", "shown"]);
  });

  it("includes hidden nodes when asked, for the canvas's styles (#142)", () => {
    const nodes: NodeDoc[] = [
      {
        type: "Hero",
        props: { id: "hero", title: "Hidden hero", image: { mediaId: "hero" }, hidden: true },
      },
      {
        type: "Section",
        props: {
          id: "s",
          hidden: true,
          content: [{ type: "Heading", props: { id: "h", text: "Inside a hidden section" } }],
        },
      },
    ];

    const html = renderNodesToHtml(nodes, siteLibrary, context, { includeHidden: true });

    expect(html).toContain("Hidden hero");
    expect(html).toContain("Inside a hidden section");
    const visited: string[] = [];
    walkNodes(nodes, siteLibrary, (node) => visited.push(node.props.id), { includeHidden: true });
    expect(visited).toEqual(["hero", "s", "h"]);
    // The export's default still leaves them out.
    expect(renderNodesToHtml(nodes, siteLibrary, context)).toBe("");
  });

  it("skips unknown component types with includeHidden, so the canvas styles the rest", () => {
    const nodes: NodeDoc[] = [
      { type: "Gone", props: { id: "old", hidden: true } },
      {
        type: "Section",
        props: {
          id: "s",
          content: [
            { type: "Removed", props: { id: "r" } },
            { type: "Heading", props: { id: "h", text: "Still styled" } },
          ],
        },
      },
    ];

    const html = renderNodesToHtml(nodes, siteLibrary, context, { includeHidden: true });

    expect(html).toContain("site-section");
    expect(html).toContain("Still styled");
    // The export leaves it out too (#2158).
    expect(renderNodesToHtml(nodes, siteLibrary, context)).toContain("Still styled");
  });

  it("behavioursUsedBy lists the scripts the components need", () => {
    const [header] = starterLayout("x").header;
    if (header === undefined) throw new Error("No Header");
    expect(behavioursUsedBy([header], siteLibrary)).toEqual(["menu"]);
    // Only a sticky Header needs the sticky script (2.6).
    expect(
      behavioursUsedBy([{ ...header, props: { ...header.props, sticky: true } }], siteLibrary),
    ).toEqual(["menu", "sticky"]);
    expect(behavioursUsedBy(starterPage().content, siteLibrary)).toEqual([]);
  });

  it.each([
    ["Carousel", "carousel"],
    ["Tabs", "tabs"],
  ])(
    "behavioursUsedBy adds the script for a link followed again to a %s's (#2984)",
    (type, own) => {
      expect(behavioursUsedBy([{ type, props: { id: "one" } }], siteLibrary)).toEqual(
        [own, "same-link"].sort(),
      );
    },
  );
});

describe("edit-only previews (UX-26)", () => {
  /** Every preview there is, on: a new one fails to compile here until this test covers it. */
  const ALL_PREVIEWS: Required<EditPreviews> = { mobileMenu: true, columnOutlines: true };
  const previewing: RenderContext = { ...context, previews: ALL_PREVIEWS };

  it("shows the Header's small screens' menu open on the canvas, marked as a preview", () => {
    const header = siteLibrary.components.Header;
    if (header === undefined) throw new Error("No Header");
    const draw = (previews: EditPreviews) =>
      renderToStaticMarkup(
        header.render({
          id: "header",
          values: header.defaults,
          slots: {},
          context: { ...context, previews },
        }),
      );

    expect(draw({ mobileMenu: true })).toContain(
      `<details class="site-menu md:hidden" data-wf-menu="" open="" ${PREVIEW_ATTRIBUTE}="mobile-menu">`,
    );
    expect(draw({})).toContain('<details class="site-menu md:hidden" data-wf-menu="">');
  });

  it("outlines each Column on the canvas while column outlines are previewed (2.17)", () => {
    const column = siteLibrary.components.Column;
    if (column === undefined) throw new Error("No Column");
    const draw = (previews: EditPreviews) =>
      renderToStaticMarkup(
        column.render({
          id: "column",
          values: column.defaults,
          slots: { content: () => null },
          context: { ...context, previews },
        }),
      );

    expect(draw({ columnOutlines: true })).toContain(
      `<div class="site-column min-w-0" ${PREVIEW_ATTRIBUTE}="column-outline">`,
    );
    expect(draw({})).toContain('<div class="site-column min-w-0">');
  });

  it("never reaches the export: every component renders the same with every preview on", () => {
    const layout = starterLayout("Rosa's Bakery");
    const everyComponent = Object.entries(siteLibrary.components).map(([type, def]) => ({
      type,
      props: { ...def.defaults, id: `every-${type}` },
    }));

    for (const nodes of [layout.header, starterPage().content, layout.footer, everyComponent]) {
      const exported = renderNodesToHtml(nodes, siteLibrary, previewing);
      expect(exported).toBe(renderNodesToHtml(nodes, siteLibrary, context));
      expect(exported).not.toContain(PREVIEW_ATTRIBUTE);
    }
  });
});
