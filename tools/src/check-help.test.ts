import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_DIR_REMOVAL } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appNameIn,
  checkHelp,
  checkHelpWords,
  HELP_PATHS,
  HELP_WORD_EXCEPTIONS,
  main,
  proseOf,
} from "./check-help.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, TEST_DIR_REMOVAL);
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

/** A repository with `pages` in docs/help, a catalogue of `types` and `app.name` set. */
function repository(
  pages: Record<string, string>,
  types: string[] = [],
  links: Record<string, { page: string; anchor?: string }> = {},
): string {
  const root = mkdtempSync(join(tmpdir(), "webforge-help-check-"));
  made.push(root);
  for (const folder of [
    HELP_PATHS.pages,
    HELP_PATHS.strings,
    "packages/site-components/src",
    "apps/desktop/src/renderer/help",
  ]) {
    mkdirSync(join(root, folder), { recursive: true });
  }
  for (const [name, text] of Object.entries(pages)) {
    writeFileSync(join(root, HELP_PATHS.pages, name), text);
  }
  const components = Object.fromEntries(types.map((type) => [type, { label: type, fields: {} }]));
  writeFileSync(join(root, HELP_PATHS.catalogue), JSON.stringify({ components }));
  writeFileSync(join(root, HELP_PATHS.links), JSON.stringify(links));
  writeFileSync(
    join(root, HELP_PATHS.strings, "app.ts"),
    'export const app = { "app.name": "Webforge" };',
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
    main(repository({ "export.md": `${front("export")}# Export` }), []);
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
