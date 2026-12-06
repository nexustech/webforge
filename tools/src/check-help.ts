// Help pages' check (5.4b, HP-5): the pages in docs/help stay readable by the app and in step
// with it.
//
// Usage (see the root "help-check" script, part of `pnpm check`):
//   node tools/src/check-help.ts
//
// Run from the repository root. It reads `docs/help/*.md` (not its README), the site components'
// catalogue (`packages/site-components/src/catalogue-data.json`) and the app's name (`app.name` in
// `packages/i18n/src/en`), and fails when `checkHelpPages` (`@webforge/help`) finds anything:
// front matter that doesn't parse, an id that's repeated or isn't its file's name, a link or anchor
// between pages that doesn't resolve, a component type on no page, on two or with no heading there,
// the app's name spelled out, raw HTML or a picture, and a **?** link (the table
// `apps/desktop/src/renderer/help/help-links.json`) to a page or heading that isn't there. It
// also fails a word the glossary avoids in a page's prose (`AVOIDED_WORDS`, `@webforge/i18n`),
// such as picture for Image, unless `HELP_WORD_EXCEPTIONS` lets that phrase through and says why.
// And it fails when the help page what-you-get.md or the README doesn't say, word for word, the
// three sentences the start screen's welcome shows (`OFFER`, UC-5, #1526): they're worded once.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkHelpPages, helpComponentsOf } from "@webforge/help/pages";
import { AVOIDED_WORDS } from "@webforge/i18n/avoided-words";

/** Where the pages, the catalogue and the strings are, from the repository root. */
export const HELP_PATHS = {
  pages: "docs/help",
  catalogue: "packages/site-components/src/catalogue-data.json",
  strings: "packages/i18n/src/en",
  /** The app's **?** links, each a page and maybe a heading. */
  links: "apps/desktop/src/renderer/help/help-links.json",
} as const;

/** `key`'s message in the string catalogue under `folder`, as written there; none if it has none. */
export function messageIn(folder: string, key: string): string | undefined {
  const pattern = new RegExp(`"${key.replaceAll(".", "\\.")}":\\s*"([^"]+)"`);
  for (const entry of readdirSync(folder).toSorted()) {
    if (!entry.endsWith(".ts") || entry.endsWith(".test.ts")) continue;
    const message = pattern.exec(readFileSync(join(folder, entry), "utf8"))?.[1];
    if (message !== undefined) return message;
  }
  return undefined;
}

/** The app's name, as `app.name` in the string catalogue under `folder` has it. */
export function appNameIn(folder: string): string {
  const name = messageIn(folder, "app.name");
  if (name === undefined) throw new Error(`No "app.name" message in ${folder}`);
  return name;
}

/**
 * What you get with the app (UC-5, #1526), in three sentences worded once: the start screen's
 * welcome shows the messages `keys` name, and the help page `page` and the repository's `readme`
 * say them word for word, the README with the app's name written out.
 */
export const OFFER = {
  keys: ["site.start.offer.files", "site.start.offer.kept", "site.start.offer.ai"],
  page: "what-you-get.md",
  readme: "README.md",
} as const;

/**
 * Where the help page among `files` or the README under `root` says other than the start screen's
 * three sentences (`OFFER`); none when all three say the same.
 */
export function checkOfferWording(
  root: string,
  files: readonly { readonly name: string; readonly text: string }[],
): readonly string[] {
  const strings = join(root, HELP_PATHS.strings);
  const appName = appNameIn(strings);
  const readmeFile = join(root, OFFER.readme);
  const copies = [
    {
      where: OFFER.page,
      text: files.find((file) => file.name === OFFER.page)?.text,
      appName: "{appName}",
    },
    {
      where: OFFER.readme,
      text: existsSync(readmeFile) ? readFileSync(readmeFile, "utf8") : undefined,
      appName,
    },
  ];
  const problems: string[] = [];
  for (const copy of copies) {
    if (copy.text === undefined)
      problems.push(`${copy.where}: isn't there to say what you get (#1526)`);
  }
  for (const key of OFFER.keys) {
    const message = messageIn(strings, key);
    if (message === undefined) {
      problems.push(`what you get: no "${key}" message in ${HELP_PATHS.strings} (#1526)`);
      continue;
    }
    for (const copy of copies) {
      const sentence = message.replaceAll("{appName}", copy.appName);
      if (copy.text !== undefined && !copy.text.includes(sentence)) {
        problems.push(
          `${copy.where}: doesn't say "${sentence}" as the start screen does (${key}); the three are worded once (#1526)`,
        );
      }
    }
  }
  return problems;
}

/** A phrase on a help page that uses a word the glossary avoids, rightly, and why (#1933). */
export type HelpWordException = {
  /** The page's file name, such as `blog.md`. */
  readonly page: string;
  /** The exact phrase, found once in the page's prose, with a few words around the avoided one. */
  readonly phrase: string;
  readonly why: string;
};

const BLOG_PICTURE = "a blog post's Picture, which the glossary keeps";
const REAL_PHOTO = "a real photograph the person supplies, not the app's Image";

/**
 * The help's phrases that keep a word the glossary avoids, each with its reason (#1933), as the
 * string catalogue's `// words:` comments do: a page can't hold a comment, since it may have no
 * raw HTML. Each phrase must be on its page exactly once, so an exception can't outlive its words or
 * quietly cover a second use.
 */
export const HELP_WORD_EXCEPTIONS: readonly HelpWordException[] = [
  { page: "ai-apps.md", phrase: "what's still yours to do: your photos", why: REAL_PHOTO },
  { page: "ai-apps.md", phrase: "To use your own photos", why: REAL_PHOTO },
  { page: "ai-apps.md", phrase: '"Photos of your workshop and team"', why: REAL_PHOTO },
  { page: "blog.md", phrase: "its title, date and picture at the top", why: BLOG_PICTURE },
  { page: "blog.md", phrase: "### A post's date, summary, picture and tags", why: BLOG_PICTURE },
  { page: "blog.md", phrase: "**Picture:**", why: BLOG_PICTURE },
  { page: "blog.md", phrase: "**Title**, **Date** and **Picture**", why: BLOG_PICTURE },
  { page: "blog.md", phrase: "with each post's picture", why: BLOG_PICTURE },
  { page: "blog.md", phrase: "**Show pictures**", why: `Latest posts' field: ${BLOG_PICTURE}` },
  { page: "blog.md", phrase: "summary and picture, the day", why: BLOG_PICTURE },
  { page: "blog.md", phrase: "no summary or no picture", why: BLOG_PICTURE },
  { page: "editing-on-the-page.md", phrase: "_Swap this photo before launch_", why: REAL_PHOTO },
  { page: "glossary.md", phrase: "a date, a summary and a picture", why: BLOG_PICTURE },
  {
    page: "glossary.md",
    phrase: "a picture or photo in Media",
    why: "the glossary's Image, defined by the everyday words it replaces",
  },
  { page: "glossary.md", phrase: "a blog post's **Picture**", why: BLOG_PICTURE },
  { page: "one-page-sites.md", phrase: "your prices, your photos", why: REAL_PHOTO },
  { page: "pages.md", phrase: "**Picture** and **Tags**", why: BLOG_PICTURE },
  {
    page: "pages.md",
    phrase: "its words and photos are yours",
    why: "the Terms page's own words about the business's photographs (`termsPage.useCopy`)",
  },
  { page: "site-check.md", phrase: "**Post pictures**", why: `Site Check's tip: ${BLOG_PICTURE}` },
  { page: "site-check.md", phrase: "A blog post has no picture", why: BLOG_PICTURE },
  {
    page: "undo-and-history.md",
    phrase: '"Changed Image picture"',
    why: 'the undo label as the app shows it, not "Changed Image image" (`history.part.picture`)',
  },
];

/**
 * `text`'s prose, the part a person reads as sentences: its front matter, code (spans and fenced
 * blocks) and link targets blanked with spaces, so lines and columns stay where they were.
 */
export function proseOf(text: string): string {
  const blank = (part: string) => part.replace(/[^\n]/g, " ");
  return text
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, blank)
    .replace(/^```[\s\S]*?^```/gm, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/\]\([^)\n]*\)/g, (link) => `](${blank(link.slice(2))}`);
}

/**
 * The words the glossary avoids in the prose of `files`, the help pages (#1933): each one, by page
 * and line, but those in a phrase `exceptions` lists for its page and the words the help leaves
 * out (`help: false`). An exception whose phrase isn't on its page exactly once, or that holds no
 * avoided word, is reported too.
 */
export function checkHelpWords(
  files: readonly { readonly name: string; readonly text: string }[],
  exceptions: readonly HelpWordException[] = HELP_WORD_EXCEPTIONS,
): readonly string[] {
  const words = AVOIDED_WORDS.filter((word) => word.help !== false);
  const problems: string[] = [];
  for (const { name, text } of files) {
    let prose = proseOf(text);
    for (const { page, phrase } of exceptions) {
      if (page !== name) continue;
      const times = prose.split(phrase).length - 1;
      if (times !== 1) {
        problems.push(
          `${name}: the exception "${phrase}" is on the page ${times} times, not once: ${times === 0 ? "remove it from HELP_WORD_EXCEPTIONS" : "make its phrase longer"}`,
        );
        continue;
      }
      if (!words.some(({ match }) => match.test(phrase))) {
        problems.push(
          `${name}: the exception "${phrase}" has no word the glossary avoids: remove it`,
        );
      }
      prose = prose.replace(phrase, phrase.replace(/[^\n]/g, " "));
    }
    prose.split("\n").forEach((line, index) => {
      for (const { match, use } of words) {
        for (const found of line.matchAll(
          new RegExp(match.source, `${match.flags.replace("g", "")}g`),
        )) {
          problems.push(
            `${name}:${index + 1}: "${found[0]}" is a word the glossary avoids: say ${use}, or list the phrase in HELP_WORD_EXCEPTIONS (tools/src/check-help.ts) with why`,
          );
        }
      }
    });
  }
  for (const { page, phrase } of exceptions) {
    if (!files.some((file) => file.name === page)) {
      problems.push(`${page}: the exception "${phrase}" is for a page that isn't there`);
    }
  }
  return problems;
}

/**
 * What's wrong with the help pages under `root`, the repository, with `exceptions` to the avoided
 * words; none when all is well.
 */
export function checkHelp(
  root: string,
  exceptions: readonly HelpWordException[] = HELP_WORD_EXCEPTIONS,
): readonly string[] {
  const folder = join(root, HELP_PATHS.pages);
  const files = readdirSync(folder)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .toSorted()
    .map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") }));
  const catalogue = JSON.parse(readFileSync(join(root, HELP_PATHS.catalogue), "utf8")) as {
    components: Parameters<typeof helpComponentsOf>[0];
  };
  const pages = checkHelpPages({
    files,
    components: helpComponentsOf(catalogue.components),
    appName: appNameIn(join(root, HELP_PATHS.strings)),
    links: Object.values(
      JSON.parse(readFileSync(join(root, HELP_PATHS.links), "utf8")) as Record<
        string,
        { page: string; anchor?: string }
      >,
    ),
  });
  return [...pages, ...checkHelpWords(files, exceptions), ...checkOfferWording(root, files)];
}

/** Checks the help pages under `root` and says what it found; sets a failing exit code if any. */
export function main(
  root = process.cwd(),
  exceptions: readonly HelpWordException[] = HELP_WORD_EXCEPTIONS,
): void {
  const problems = checkHelp(root, exceptions);
  if (problems.length > 0) {
    console.error(`The help pages in ${HELP_PATHS.pages} have ${problems.length} problem(s):`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error("The rules are in docs/help/README.md.");
    process.exitCode = 1;
    return;
  }
  console.log(`The help pages in ${HELP_PATHS.pages} are all in order.`);
}

if (import.meta.main) {
  main();
}
