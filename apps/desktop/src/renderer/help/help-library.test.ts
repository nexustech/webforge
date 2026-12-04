import { helpWithSomeWords, searchHelp } from "@webforge/help";
import { EVERYDAY_WORDS } from "@webforge/i18n/avoided-words";
import { describe, expect, it } from "vitest";
import { bundledHelpLibrary, helpLibraryOf } from "./help-library.js";
import { helpLinkDestination } from "./help-navigation.js";

const page = (id: string, title: string) =>
  `---\nid: ${id}\ntitle: ${title}\nsummary: About ${id}.\nrelated: []\nupdated: 2026-11-07\n---\n\n# ${title}\n`;

describe("helpLibraryOf (5.4b)", () => {
  it("reads the pages, leaves out one it can't, and orders them by the contents", () => {
    const library = helpLibraryOf(
      {
        "/docs/help/README.md": "ignored",
        "/docs/help/export.md": page("export", "Export"),
        "/docs/help/publish.md": page("publish", "Publish"),
        "/docs/help/themes.md": page("themes", "Themes"),
        "/docs/help/broken.md": "# No front matter",
      },
      "## Contents\n\n**Going live**\n- [Publish](publish.md)\n- [Gone](gone.md)\n- [Export](export.md)\n",
    );

    expect([...library.pages.keys()].sort()).toEqual(["export", "publish", "themes"]);
    expect(library.contents).toEqual([{ title: "Going live", pages: ["publish", "export"] }]);
    // Search goes through the contents' order, then the pages the contents leave out.
    expect(library.ordered.map((each) => each.id)).toEqual(["publish", "export", "themes"]);
  });

  it("fills {appName} in a page's title and summary (#1016)", () => {
    const glossary = page("glossary", "{appName}'s words").replace(
      "About glossary.",
      "The words {appName} uses.",
    );
    const library = helpLibraryOf({ "/docs/help/glossary.md": glossary }, "");

    expect(library.pages.get("glossary")).toMatchObject({
      title: "Webforge's words",
      summary: "The words Webforge uses.",
    });
  });
});

describe("the bundled pages' contents (#1016)", () => {
  it("shows no {appName} in any title or summary", () => {
    for (const each of bundledHelpLibrary().ordered) {
      expect(`${each.title} ${each.summary}`).not.toContain("{appName}");
    }
  });
});

describe("bundledHelpLibrary (HP-6)", () => {
  it("bundles every page in docs/help, each read, and lists each in the contents", () => {
    // Every file in the folder, as Vite finds them, without reading them.
    const files = Object.keys(import.meta.glob("../../../../../docs/help/*.md"))
      .map((path) => path.slice(path.lastIndexOf("/") + 1, -3))
      .filter((name) => name !== "README")
      .sort();
    expect(files.length).toBeGreaterThan(20);
    const library = bundledHelpLibrary();

    expect([...library.pages.keys()].sort()).toEqual(files);
    expect(library.contents.flatMap((group) => group.pages).sort()).toEqual(files);
    expect(bundledHelpLibrary()).toBe(library);
  });

  it("finds the glossary by each word it explains (#856, UX-29)", () => {
    const [markdown = ""] = Object.values(
      import.meta.glob<string>("../../../../../docs/help/glossary.md", {
        query: "?raw",
        import: "default",
        eager: true,
      }),
    );
    // Each item's words in bold before its colon: "**Header and Footer:**", "**Form** and
    // **Contact form:**".
    const terms = [...markdown.matchAll(/^- (.+?):\*\*/gm)].flatMap(([, item = ""]) =>
      [...`${item}**`.matchAll(/\*\*([^*]+?)\*\*/g)].map(([, term = ""]) => term.replace(/…$/, "")),
    );
    expect(terms.length).toBeGreaterThan(40);
    const pages = [...bundledHelpLibrary().pages.values()];

    for (const term of terms) {
      expect(
        searchHelp(pages, term).map((found) => found.id),
        term,
      ).toContain("glossary");
    }
  });

  it("finds the Media and Image pages by picture or photo, which now say image (#1933)", () => {
    const pages = [...bundledHelpLibrary().pages.values()];
    for (const word of ["picture", "photos", "Picture"]) {
      const found = searchHelp(pages, word).map((page) => page.id);
      expect(found, word).toContain("media");
      expect(found, word).toContain("elements");
    }
    expect(searchHelp(pages, "document").map((page) => page.id)).toContain("links");
  });

  it("finds each everyday word's term's page, and a misspelt title's (#1938)", () => {
    const pages = [...bundledHelpLibrary().pages.values()];
    const ids = (query: string) => searchHelp(pages, query).map((page) => page.id);
    // One word people type for each of the list's entries.
    const examples = [
      "website address",
      "colour scheme",
      "remove page",
      "search and replace",
      "dark mode",
      "custom CSS",
      "embed HTML",
      "checkout",
      "master page",
      "fade in",
      "color",
      "favorites",
      "website",
      "upload",
      "deploy",
      "snapshots",
      "preferences",
      "typeface",
      "comment",
      "padding",
      "margin",
      "breakpoints",
      "appointments",
      "collapsible",
      "spreadsheet",
      "validation",
      "assets",
      "unpublished",
      "starter",
      "symbol",
      "inspector",
      "navigator",
      "chatbot",
      "integrations",
    ];
    for (const { match } of EVERYDAY_WORDS) {
      expect(
        examples.some((example) => match.test(example)),
        `${match} has an example`,
      ).toBe(true);
    }
    for (const example of examples) {
      const entry = EVERYDAY_WORDS.find(({ match }) => match.test(example));
      const term = entry?.finds[0] ?? "";
      const termPage = ids(term)[0];
      expect(termPage, `${term} has a page`).toBeDefined();
      expect(ids(example), example).toContain(termPage);
    }

    expect(ids("deploy")[0]).toBe("publish");
    // A misspelling finds what the word spelt right does, and maybe a near word's pages too
    // ("testimonals" is a letter from testimonial as well).
    expect(ids("gallery")).not.toEqual([]);
    expect(ids("Galery")).toEqual(ids("gallery"));
    expect(ids("testimonals")).toEqual(expect.arrayContaining(ids("testimonials")));
    expect(ids("pgae settings")).toContain("pages");
  });

  it("finds nothing, and suggests nothing, for words no page has (#1938)", () => {
    const pages = [...bundledHelpLibrary().pages.values()];
    expect(searchHelp(pages, "volcano")).toEqual([]);
    expect(helpWithSomeWords(pages, "volcano")).toEqual([]);
    expect(helpWithSomeWords(pages, "publish volcano").map((page) => page.id)[0]).toBe("publish");
  });
});

describe("helpLinkDestination", () => {
  it("keeps links between pages in Help, opens the web in the browser, and nothing else", () => {
    expect(helpLinkDestination("forms.md", "site-check")).toEqual({
      kind: "help",
      target: { page: "forms" },
    });
    expect(helpLinkDestination("pages.md#page-settings", "site-check")).toEqual({
      kind: "help",
      target: { page: "pages", anchor: "page-settings" },
    });
    expect(helpLinkDestination("#tips", "site-check")).toEqual({
      kind: "help",
      target: { page: "site-check", anchor: "tips" },
    });
    expect(helpLinkDestination("https://www.example.org/a?b", "x")).toEqual({
      kind: "web",
      url: "https://www.example.org/a?b",
    });
    for (const href of [
      "",
      "#",
      "../../research/x.md",
      "mailto:rosa@example.org",
      "file:///c",
      // Plain http can be read or changed on the way (5.6).
      "http://www.example.org/",
    ]) {
      expect(helpLinkDestination(href, "x")).toEqual({ kind: "none" });
    }
    expect(helpLinkDestination("#tips", undefined)).toEqual({ kind: "none" });
  });
});
