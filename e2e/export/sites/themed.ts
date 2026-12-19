import { DEFAULT_THEME, type NodeDoc, type SiteSnapshot } from "@webforge/model";
import { type SiteFolder, siteDir } from "./site.js";

/**
 * The fixture site in a theme of its own (#423), exported in the same opening of the app as the
 * fixture (`sites/fixture.ts` builds both), into a folder of its own.
 */
export const THEMED_SITE: SiteFolder = { dir: siteDir("themed") };

/**
 * `site` in a theme of its own (#423): square, large, outline buttons, strong shadows and links
 * underlined only on hover, with running text that has a link in it and a Button set to Filled on the
 * home page; Google Analytics with its consent banner (3.8); and Web3Forms with the web address,
 * so its forms send visitors to a thank-you page (3.7); and code of its own (3.9).
 */
export function themed(site: SiteSnapshot): SiteSnapshot {
  const [home, ...rest] = site.pages;
  if (home === undefined) throw new Error("The fixture site has no pages");
  const linked: NodeDoc = {
    type: "Text",
    props: { id: "linked", text: '<p>Read <a href="about.html">our story</a>.</p>' },
  };
  // A Reversed section with a link in its text: the link takes the inverse main colour.
  const reversed: NodeDoc = {
    type: "Section",
    props: {
      id: "reversed",
      colors: "inverse",
      content: [
        {
          type: "Text",
          props: { id: "reversed-text", text: '<p>See <a href="about.html">our menu</a>.</p>' },
        },
      ],
    },
  };
  // A Button the person set to Filled: the theme's outline style never reaches it (PH2-14).
  const filled: NodeDoc = {
    type: "Button",
    props: {
      id: "filled",
      label: "Call us",
      link: "tel:+441234567890",
      style: "primary",
      size: "medium",
    },
  };
  return {
    ...site,
    theme: {
      ...DEFAULT_THEME,
      preset: "outline",
      buttons: { shape: "square", size: "l", style: "outline" },
      shadow: "strong",
      links: { underline: "hover" },
    },
    // Google Analytics behind its consent banner (3.8): consent.spec.ts opens it from disk.
    analytics: { measurementId: "G-ABC123DEF4", consentBanner: true },
    // Web3Forms, which sends a visitor to the site's thank-you page, and the web address it needs
    // to (3.7): forms.spec.ts opens them from disk.
    formService: { kind: "web3forms", accessKey: "0f8fad5b-d9cb-469f-a165-70867728950e" },
    settings: { ...site.settings, "address.url": "https://rosas-bakery.example" },
    // The site's own code (3.9): site-code.spec.ts checks each part runs from disk. The note's
    // classes are single-quoted, and `tracking-widest` is used nowhere else.
    code: {
      css: "#own-note {\n  outline: 3px solid rgb(255, 0, 0);\n}",
      js: 'function ownGreeting() {\n  return "Hello";\n}\ndocument.documentElement.dataset.ownScript = "ran";',
      head: '<meta name="own-head" content="yes">',
      bodyEnd: "<p id='own-note' class='tracking-widest'>Thanks for visiting</p>",
    },
    pages: [
      {
        ...home,
        doc: {
          ...home.doc,
          // The Hero with a second button (HH-5): beside the theme's outlined buttons, a text link.
          content: [
            ...home.doc.content.map((node) =>
              node.type === "Hero"
                ? {
                    ...node,
                    props: {
                      ...node.props,
                      secondButtonLabel: "Book a table",
                      secondButtonLink: { kind: "url", href: "https://example.com/book" },
                    },
                  }
                : node,
            ),
            linked,
            filled,
            reversed,
          ],
        },
      },
      ...rest,
    ],
  };
}
