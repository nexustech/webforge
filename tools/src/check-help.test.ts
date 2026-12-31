import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OFFER_KEYS } from "@webforge/i18n/offer";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HELP_INDEX_PATHS, helpIndexIn, main as writeHelpIndex } from "./build-help-index.js";
import {
  appNameIn,
  checkHelp,
  checkHelpWords,
  checkOfferWording,
  HELP_PATHS,
  HELP_WORD_EXCEPTIONS,
  main,
  messageIn,
  OFFER,
  proseOf,
} from "./check-help.js";
import { THEME_PAGE } from "./check-theme-help.js";

const tempDir = tempDirFactory("webforge-help-check-");
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

/** The start screen's three sentences, as the strings, the help page and the README say them. */
const SAID = ["Your site is yours.", "Your work is kept.", "AI only if you turn {appName}'s on."];
const offerPage = (said: readonly string[] = SAID) =>
  `${front("what-you-get")}# What you get\n\n${said.map((each) => `- ${each}`).join("\n")}\n`;

/** The repository's own Themes page, which has every setting (#2113), with its links as plain text. */
const themePage = () =>
  `${front("themes")}${readFileSync(
    join(import.meta.dirname, "../../docs/help", THEME_PAGE),
    "utf8",
  )
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")}`;

/**
 * A repository with `pages` in docs/help, a catalogue of `types` and `app.name` set, and the
 * start screen's three sentences in its strings, its help page what-you-get.md and its README.
 */
function repository(
  pages: Record<string, string>,
  types: string[] = [],
  links: Record<string, { page: string; anchor?: string }> = {},
): string {
  const root = tempDir();
  for (const folder of [
    HELP_PATHS.pages,
    HELP_PATHS.strings,
    "packages/site-components/src",
    "apps/desktop/src/renderer/help",
  ]) {
    mkdirSync(join(root, folder), { recursive: true });
  }
  for (const [name, text] of Object.entries({
    [OFFER.page]: offerPage(),
    [THEME_PAGE]: themePage(),
    ...pages,
  })) {
    writeFileSync(join(root, HELP_PATHS.pages, name), text);
  }
  writeFileSync(
    join(root, OFFER.readme),
    SAID.map((each) => each.replaceAll("{appName}", "Webforge")).join("\n"),
  );
  const components = Object.fromEntries(types.map((type) => [type, { label: type, fields: {} }]));
  if (!Object.hasOwn(pages, "README.md")) {
    writeFileSync(join(root, HELP_INDEX_PATHS.readme), "# Help\n");
  }
  writeFileSync(join(root, HELP_PATHS.catalogue), JSON.stringify({ components }));
  writeFileSync(join(root, HELP_PATHS.links), JSON.stringify(links));
  writeFileSync(
    join(root, HELP_PATHS.strings, "app.ts"),
    // Each sentence on the line after its key, as Biome writes a long one.
    `export const app = {\n  "app.name": "Webforge",\n${OFFER_KEYS.map(
      (key, at) => `  "${key}":\n    "${SAID[at]}",`,
    ).join("\n")}\n};`,
  );
  return root;
}

const front = (id: string, extra = "") =>
  `---\nid: ${id}\ntitle: T\nsummary: S.\nrelated: []\nupdated: 2026-11-07\n${extra}---\n\n`;

describe("check-help (5.4b, HP-5)", () => {
  it("passes good pages, and leaves the README out", () => {
    const root = repository(
      {
        "README.md": "# Help\n\nWebforge's help, with <b>HTML</b> allowed here.",
        "export.md": `${front("export", "components: [Hero]\n")}# Export\n\nSee [Publish](publish.md).\n\n## Hero`,
        "publish.md": `${front("publish")}# Publish\n\n{appName} sends it.`,
      },
      ["Hero"],
    );
    expect(checkHelp(root, [])).toEqual([]);
  });

  it("checks the app's ? links against the pages", () => {
    const root = repository({ "export.md": `${front("export")}# Export\n\n## Options` }, [], {
      export: { page: "export" },
      options: { page: "export", anchor: "options" },
      gone: { page: "export", anchor: "gone" },
    });
    expect(checkHelp(root, [])).toEqual(["? links: no heading export#gone"]);
  });

  it("finds what's wrong in the pages, against the catalogue and the app's name", () => {
    const root = repository(
      { "export.md": `${front("export")}# Export\n\nWebforge sends it to [Publish](publish.md).` },
      ["Hero"],
    );
    expect(checkHelp(root, [])).toEqual([
      "export.md: spells out Webforge; write {appName}",
      "export.md: links to a page that isn't there: publish.md",
      "components: Hero is on no page",
    ]);
  });

  it("says the pages are in order, or lists each problem and fails", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = repository({ "export.md": `${front("export")}# Export` });
    writeHelpIndex(root);
    main(root, []);
    expect(log).toHaveBeenCalledWith("The help pages in docs/help are all in order.");
    expect(process.exitCode).toBeUndefined();

    main(repository({ "export.md": `${front("export")}# Export\n\n[Gone](gone.md)` }), []);
    expect(error).toHaveBeenCalledWith("  export.md: links to a page that isn't there: gone.md");
    expect(process.exitCode).toBe(1);
  });

  it("reads the app's name from the string catalogue, or says it can't", () => {
    const root = repository({});
    const strings = join(root, HELP_PATHS.strings);
    // Tests and other files in the folder aren't read for it.
    writeFileSync(join(strings, "a.test.ts"), 'const x = { "app.name": "Testforge" };');
    writeFileSync(join(strings, "README.md"), '"app.name": "Readforge"');
    expect(appNameIn(strings)).toBe("Webforge");
    expect(() => appNameIn(join(root, HELP_PATHS.pages))).toThrow(/No "app.name"/);
  });
});

describe("the pages' index (#3004)", () => {
  const PAGES = {
    "README.md": "## Contents\n\n**Going live**\n- [Publish](publish.md)\n- [Export](export.md)\n",
    "export.md": `${front("export")}# Export\n\n## Options`,
    "publish.md": `${front("publish")}# Publish`,
  };
  const LINKS = { options: { page: "export", anchor: "options" } };
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

  it("is out of date until pnpm help-index writes it, and again when a title changes", () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = quiet();
    const root = repository(PAGES, [], LINKS);
    const stale =
      "  apps/desktop/src/renderer/help/help-index.json is out of date: run pnpm help-index and commit it";
    main(root, []);
    expect(error).toHaveBeenCalledWith(stale);
    expect(process.exitCode).toBe(1);

    process.exitCode = undefined;
    error.mockClear();
    writeHelpIndex(root);
    main(root, []);
    expect(error).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();

    const page = join(root, HELP_PATHS.pages, "publish.md");
    writeFileSync(page, readFileSync(page, "utf8").replace("title: T", "title: Going live"));
    main(root, []);
    expect(error).toHaveBeenCalledWith(stale);
  });

  it("is out of date, not a crash, with a merge's conflict markers in it", () => {
    const error = quiet();
    const root = repository(PAGES, [], LINKS);
    writeHelpIndex(root);
    const index = join(root, HELP_INDEX_PATHS.index);
    const written = readFileSync(index, "utf8");
    writeFileSync(index, `<<<<<<< HEAD\n${written}=======\n${written}>>>>>>> main\n`);
    main(root, []);
    expect(error).toHaveBeenCalledWith(
      "  apps/desktop/src/renderer/help/help-index.json is out of date: run pnpm help-index and commit it",
    );
    expect(process.exitCode).toBe(1);
  });

  it("has the pages in the contents' order, with the headings a ? and an element's help open", () => {
    const explained = { "export.md": `${front("export", "components: [Options]\n")}## Options` };
    const root = repository({ ...PAGES, ...explained }, ["Options"], LINKS);
    expect(helpIndexIn(root).slice(0, 2)).toEqual([
      { id: "publish", title: "T", summary: "S.", headings: [], elements: [] },
      {
        id: "export",
        title: "T",
        summary: "S.",
        headings: [{ anchor: "options", text: "Options" }],
        elements: [{ type: "Options", anchor: "options" }],
      },
    ]);
  });

  it("isn't written while a ? opens no page or heading, saying which", () => {
    const error = quiet();
    const root = repository(PAGES, [], {
      gone: { page: "export", anchor: "gone" },
      lost: { page: "lost" },
    });
    writeHelpIndex(root);
    expect(error).toHaveBeenCalledWith("? links: no heading export#gone\n? links: no page lost");
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(root, HELP_INDEX_PATHS.index))).toBe(false);
  });
});

describe("the glossary's avoided words in the help's prose (#1933)", () => {
  const page = (name: string, body: string) => ({ name, text: `${front("x")}${body}\n` });

  it("fails a picture or photo that names the app's Image, by page and line", () => {
    const problems = checkHelpWords(
      [page("media.md", "# Media\n\nChoose a picture from Media.")],
      [],
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^media\.md:11: "picture" is a word the glossary avoids: say Image/,
    );
  });

  it("checks document, log in and component too, but leaves build out", () => {
    const words = checkHelpWords(
      [
        page(
          "a.md",
          "Link a document. Visitors log in. A component. How a page is built, and building it.",
        ),
      ],
      [],
    ).map((problem) => /"([^"]+)"/.exec(problem)?.[1]);
    expect(words).toEqual(["document", "log in", "component"]);
  });

  it("lets an exception's phrase through, with its reason", () => {
    const files = [page("blog.md", "# Blog\n\nEach post's picture shows at the top.")];
    const exceptions = [{ page: "blog.md", phrase: "post's picture", why: "a blog post's" }];
    expect(checkHelpWords(files, exceptions)).toEqual([]);
  });

  it("fails an exception found nowhere, found twice, holding no avoided word or for no page", () => {
    const files = [
      page("blog.md", "# Blog\n\nA post's picture. Another post's picture. An image."),
    ];
    expect(
      checkHelpWords(files, [
        { page: "blog.md", phrase: "the cover picture", why: "gone" },
        { page: "blog.md", phrase: "post's picture", why: "twice" },
        { page: "blog.md", phrase: "An image", why: "nothing to let through" },
        { page: "gone.md", phrase: "a picture", why: "no page" },
      ]).map((problem) =>
        problem.replace(/:.*?(is on the page|has no word|is for a page)/, ": $1"),
      ),
    ).toEqual([
      expect.stringMatching(/^blog\.md: is on the page 0 times/),
      expect.stringMatching(/^blog\.md: is on the page 2 times.*make its phrase longer/),
      expect.stringMatching(/^blog\.md: has no word the glossary avoids/),
      expect.stringMatching(/^blog\.md:11: "picture"/),
      expect.stringMatching(/^blog\.md:11: "picture"/),
      expect.stringMatching(/^gone\.md: is for a page that isn't there/),
    ]);
  });

  it("reads only the prose: not the front matter, code or a link's target", () => {
    const text = `${front("x", "components: [Gallery]\n")}See \`pictures.md\` and [Media](media.md#pictures).\n\n\`\`\`\nphoto\n\`\`\`\n`;
    expect(checkHelpWords([{ name: "x.md", text }], [])).toEqual([]);
    expect(proseOf("a `b` c").length).toBe("a `b` c".length);
  });

  it("finds none left in docs/help, and every exception used once", () => {
    const root = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
    expect(
      checkHelp(root, HELP_WORD_EXCEPTIONS).filter((problem) => /glossary|exception/.test(problem)),
    ).toEqual([]);
  });
});

describe("what you get, worded once (UC-5, #1526)", () => {
  it("passes when the help page and the README say the start screen's three sentences", () => {
    const root = repository({});
    expect(checkOfferWording(root)).toEqual([]);
    // A message on its own line after its key is read whole.
    expect(messageIn(join(root, HELP_PATHS.strings), OFFER_KEYS[2])).toBe(SAID[2]);
  });

  it("reads a message with an escaped quote whole, as the app shows it", () => {
    const root = repository({});
    const strings = join(root, HELP_PATHS.strings);
    writeFileSync(
      join(strings, "quoted.ts"),
      String.raw`const q = { "q.said": "Say \"yes\" here." };`,
    );
    expect(messageIn(strings, "q.said")).toBe('Say "yes" here.');
  });

  it("fails a sentence worded differently, by where and which", () => {
    const root = repository({ [OFFER.page]: offerPage(SAID.with(1, "Your work is always kept.")) });
    expect(checkOfferWording(root)).toEqual([
      `what-you-get.md: doesn't say "${SAID[1]}" as the start screen does (site.start.offer.kept); the three are worded once (#1526)`,
    ]);
    writeFileSync(join(root, HELP_PATHS.pages, OFFER.page), offerPage());
    writeFileSync(join(root, OFFER.readme), "Your site is yours.");
    expect(checkOfferWording(root)).toEqual([
      `README.md: doesn't say "${SAID[1]}" as the start screen does (site.start.offer.kept); the three are worded once (#1526)`,
      // The README has the app's name written out.
      `README.md: doesn't say "AI only if you turn Webforge's on." as the start screen does (site.start.offer.ai); the three are worded once (#1526)`,
    ]);
  });

  it("fails a missing message, and stops without the page or the README", () => {
    const root = repository({});
    writeFileSync(
      join(root, HELP_PATHS.strings, "app.ts"),
      'export const app = { "app.name": "Webforge" };',
    );
    expect(checkOfferWording(root)).toEqual(
      OFFER_KEYS.map((key) => `what you get: no "${key}" message in ${HELP_PATHS.strings} (#1526)`),
    );
    rmSync(join(root, OFFER.readme));
    expect(() => checkOfferWording(root)).toThrow(/README\.md/);
  });

  it("is part of help-check, apart from the pages' own checks", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = repository({});
    writeFileSync(join(root, OFFER.readme), "Nothing.");
    expect(checkHelp(root, [])).toEqual([]);
    main(root, []);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/^ {2}README\.md: doesn't say/));
    expect(process.exitCode).toBe(1);
  });

  it("fails when the Themes page leaves out a setting (#2113)", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = repository({ [THEME_PAGE]: themePage().replace("**Shadows:**", "Shadows:") });
    writeHelpIndex(root);
    main(root, []);
    expect(error).toHaveBeenCalledTimes(3);
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(/^ {2}themes\.md: the theme setting \*\*Shadows\*\*/),
    );
    expect(process.exitCode).toBe(1);
  });

  it("finds the repository's three copies worded the same", () => {
    expect(checkOfferWording(join(import.meta.dirname, "..", ".."))).toEqual([]);
  });
});
