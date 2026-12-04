// The help pages (5.4b, HP-2, HP-6): `docs/help/*.md` read, checked and searched. The app bundles
// them and shows them in its Help window; `pnpm help-check` runs the same checks on the files.
//
// This file has no relative imports, so Node can run `tools/src/check-help.ts` on it directly
// with type stripping, as the other repository scripts run.

import { AVOIDED_WORDS } from "@webforge/i18n/avoided-words";
import { Lexer, type Token, type Tokens } from "marked";
import { z } from "zod";

export type { Token, Tokens } from "marked";

/**
 * A page's front matter (HP-2, `docs/help/README.md`): its `id` is its file name without `.md`,
 * which never changes once the app links to it; `components` are the site component types it
 * explains, for *Help for this element*; `updated` is the date it was last checked against the app;
 * `status: partial` marks a feature that's only partly there.
 */
export const helpFrontMatterSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().min(1),
  summary: z.string().min(1),
  components: z.array(z.string().min(1)).optional(),
  related: z.array(z.string().min(1)),
  updated: z.iso.date(),
  status: z.literal("partial").optional(),
});

/** See {@link helpFrontMatterSchema}. */
export type HelpFrontMatter = z.infer<typeof helpFrontMatterSchema>;

/** A heading of a page, with the anchor a link reaches it by (`pages.md#page-settings`). */
export type HelpHeading = {
  readonly depth: number;
  /** As written, without its Markdown. */
  readonly text: string;
  readonly anchor: string;
  /** Its token in the page's {@link HelpPage.tokens}, for drawing it with its anchor. */
  readonly token: Tokens.Heading;
};

/** A help page: its front matter, and its text as Markdown tokens for the Help window to draw. */
export type HelpPage = HelpFrontMatter & {
  readonly tokens: readonly Token[];
  readonly headings: readonly HelpHeading[];
  /** Every link's address, as written. */
  readonly links: readonly string[];
  /** All of its words, without Markdown, for search. */
  readonly text: string;
};

/** Why a page couldn't be read: its front matter is missing or doesn't parse. */
export class HelpPageError extends Error {
  override readonly name = "HelpPageError";
}

/** A key and value of the front matter: `id: export`, or a list such as `related: [a, b]`. */
const FIELD = /^([a-z]+):\s*(.*)$/;

/** The front matter's fields, before they're checked, and the Markdown after it. */
function splitFrontMatter(text: string): {
  readonly fields: Record<string, string | string[]>;
  readonly body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (match === null) throw new HelpPageError("It doesn't start with front matter between ---");
  const fields: Record<string, string | string[]> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const field = FIELD.exec(line);
    if (field === null) throw new HelpPageError(`Front matter line not understood: ${line}`);
    const [, key = "", raw = ""] = field;
    if (Object.hasOwn(fields, key)) throw new HelpPageError(`Front matter repeats ${key}`);
    const value = raw.trim();
    const list = /^\[(.*)\]$/.exec(value);
    fields[key] =
      list === null
        ? value
        : (list[1] ?? "")
            .split(",")
            .map((item) => item.trim())
            .filter((item) => item !== "");
  }
  return { fields, body: text.slice(match[0].length) };
}

/** The words of `tokens`, without their Markdown. */
function plainText(tokens: readonly Token[]): string {
  return tokens
    .map((token): string => {
      switch (token.type) {
        case "list":
          return (token as Tokens.List).items.map((item) => plainText(item.tokens)).join("\n");
        case "table": {
          const table = token as Tokens.Table;
          return [table.header, ...table.rows]
            .map((row) => row.map((cell) => plainText(cell.tokens)).join(" "))
            .join("\n");
        }
        case "space":
        case "hr":
        case "html":
          return "";
        case "codespan":
        case "code":
          return (token as Tokens.Codespan).text;
        case "br":
          return "\n";
        default: {
          const inner = (token as { tokens?: Token[] }).tokens;
          if (inner !== undefined) return plainText(inner);
          return "text" in token ? String(token.text) : "";
        }
      }
    })
    .join(separatorOf(tokens));
}

const BLOCKS = new Set(["paragraph", "heading", "list", "table", "code", "blockquote", "hr"]);

/** Blocks on lines of their own; inline tokens run together. */
function separatorOf(tokens: readonly Token[]): string {
  return tokens.some((token) => BLOCKS.has(token.type)) ? "\n" : "";
}

/**
 * The anchor of a heading `text`, as GitHub makes it, so links work on GitHub and in the app alike:
 * lower case, without punctuation, spaces as hyphens. `taken` makes a repeated one unique (`-1`).
 */
export function anchorFor(text: string, taken?: Map<string, number>): string {
  const base = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\- _]/gu, "")
    .replace(/ /g, "-");
  if (taken === undefined) return base;
  const seen = taken.get(base) ?? 0;
  taken.set(base, seen + 1);
  return seen === 0 ? base : `${base}-${seen}`;
}

/** Each token of `tokens`, and every token inside it, in order. */
function* eachToken(tokens: readonly Token[]): Generator<Token> {
  for (const token of tokens) {
    yield token;
    if (token.type === "list") {
      for (const item of (token as Tokens.List).items) yield* eachToken(item.tokens);
    } else if (token.type === "table") {
      const table = token as Tokens.Table;
      for (const cell of [...table.header, ...table.rows.flat()]) yield* eachToken(cell.tokens);
    } else {
      const inner = (token as { tokens?: Token[] }).tokens;
      if (inner !== undefined) yield* eachToken(inner);
    }
  }
}

/** The page in `text`, the contents of `docs/help/<id>.md`; throws {@link HelpPageError}. */
export function parseHelpPage(text: string): HelpPage {
  const { fields, body } = splitFrontMatter(text);
  const front = helpFrontMatterSchema.safeParse(fields);
  if (!front.success) {
    const problem = front.error.issues[0];
    throw new HelpPageError(
      `Front matter: ${problem?.path.join(".") || "page"}: ${problem?.message ?? "invalid"}`,
    );
  }
  // GitHub's Markdown, for its tables. Raw HTML comes out as tokens of its own, which the Help
  // window never draws as HTML and `checkHelpPages` fails.
  const tokens = new Lexer({ gfm: true }).lex(body);
  const taken = new Map<string, number>();
  const headings: HelpHeading[] = [];
  const links: string[] = [];
  for (const token of eachToken(tokens)) {
    if (token.type === "heading") {
      const heading = token as Tokens.Heading;
      const plain = plainText(heading.tokens);
      headings.push({
        depth: heading.depth,
        text: plain,
        anchor: anchorFor(plain, taken),
        token: heading,
      });
    } else if (token.type === "link") {
      links.push((token as Tokens.Link).href);
    }
  }
  return { ...front.data, tokens, headings, links, text: plainText(tokens) };
}

/** A group of the Help window's contents, as `docs/help/README.md` lists them. */
export type HelpContentsGroup = {
  readonly title: string;
  readonly pages: readonly string[];
};

/**
 * The contents in `readme`, `docs/help/README.md`: under its *Contents* heading, each bold line
 * starts a group, and each page it links to after that is in it, in order. A group that links to
 * no page (*Still to come*) is left out.
 */
export function parseHelpContents(readme: string): readonly HelpContentsGroup[] {
  const section = /^## Contents\s*$([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(readme)?.[1] ?? "";
  const groups: { title: string; pages: string[] }[] = [];
  for (const line of section.split(/\r?\n/)) {
    const title = /^\*\*(.+?)\*\*/.exec(line.trim())?.[1];
    if (title !== undefined) {
      groups.push({ title, pages: [] });
      continue;
    }
    const group = groups.at(-1);
    if (group === undefined || !/^\s*-\s/.test(line)) continue;
    for (const [, id = ""] of line.matchAll(/\]\(([a-z0-9-]+)\.md(?:#[^)]*)?\)/g)) {
      if (!group.pages.includes(id)) group.pages.push(id);
    }
  }
  return groups.filter((group) => group.pages.length > 0);
}

/**
 * `query` as typed, and with each word the glossary avoids put as the glossary's word (#1933):
 * "picture frames" is also "image frames", so a page that now says image is still found.
 */
function queriesFor(query: string): readonly string[] {
  let queries = [query];
  for (const { match, finds } of AVOIDED_WORDS) {
    if (!match.test(query)) continue;
    const every = new RegExp(match.source, `${match.flags.replace("g", "")}g`);
    queries = [
      ...queries,
      ...finds.flatMap((word) => queries.map((each) => each.replace(every, word))),
    ];
  }
  return queries;
}

/**
 * The pages whose title, summary or text has every word of `query`, best first: a word in the title
 * counts most, then in the summary. Pages that rank alike keep `pages`' order. Nothing for a query
 * with no words. A word the glossary avoids finds the glossary's word too ({@link queriesFor}).
 */
export function searchHelp(pages: readonly HelpPage[], query: string): readonly HelpPage[] {
  const queries = queriesFor(query)
    .map((each) => each.toLowerCase().split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0);
  if (queries.length === 0) return [];
  return pages
    .map((page, order) => {
      const title = page.title.toLowerCase();
      const summary = page.summary.toLowerCase();
      const text = page.text.toLowerCase();
      const scores = queries
        .filter((words) =>
          words.every(
            (word) => title.includes(word) || summary.includes(word) || text.includes(word),
          ),
        )
        .map((words) =>
          words.reduce(
            (sum, word) => sum + (title.includes(word) ? 4 : 0) + (summary.includes(word) ? 2 : 0),
            0,
          ),
        );
      return scores.length === 0 ? undefined : { page, order, score: Math.max(...scores) };
    })
    .filter((found) => found !== undefined)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ page }) => page);
}

/** A **?** link's destination (5.4b): a page, and maybe a heading on it. */
export type HelpLink = { readonly page: string; readonly anchor?: string };

/** A site component as *Help for this element* needs it: its type, name and child items' types. */
export type HelpComponent = {
  readonly type: string;
  /** Its name, as the Add panel and the page's heading for it have it. */
  readonly label: string;
  /** The child items its slots hold (a Gallery's images), which have no heading of their own. */
  readonly children: readonly string[];
};

/** A component as the catalogue's data has it (`@webforge/site-components/catalogue-data`). */
type CatalogueComponent = {
  readonly label: string;
  readonly place?: string;
  readonly fields: Readonly<Record<string, unknown>>;
};

/**
 * The catalogue's `components` as {@link HelpComponent}s: a component's children are the child
 * items (`place: "child"`) its slots allow.
 */
export function helpComponentsOf(
  catalogue: Readonly<Record<string, CatalogueComponent>>,
): readonly HelpComponent[] {
  const items = new Set(
    Object.entries(catalogue)
      .filter(([, component]) => component.place === "child")
      .map(([type]) => type),
  );
  return Object.entries(catalogue).map(([type, component]) => ({
    type,
    label: component.label,
    children: Object.values(component.fields).flatMap((field) => {
      const { kind, allow } = field as { kind?: unknown; allow?: unknown };
      if (kind !== "slot" || !Array.isArray(allow)) return [];
      return allow.filter((each): each is string => typeof each === "string" && items.has(each));
    }),
  }));
}

/**
 * Where *Help for this element* opens for each component type (UX-24): the page whose `components`
 * lists it, at the heading named after it; a child item (a Gallery's image) at its parent's, on
 * the same page; else the first heading that names it (the Header, under *Header and Footer*). A
 * type with none of those is left out, which `pnpm help-check` fails.
 */
export function componentHelp(
  pages: readonly HelpPage[],
  components: readonly HelpComponent[],
): ReadonlyMap<string, Required<HelpLink>> {
  const byType = new Map(components.map((component) => [component.type, component]));
  const resolve = (type: string, seen: ReadonlySet<string>): Required<HelpLink> | undefined => {
    const component = byType.get(type);
    const page = pages.find((each) => each.components?.includes(type));
    if (component === undefined || page === undefined || seen.has(type)) return undefined;
    const sections = page.headings.filter((heading) => heading.depth > 1);
    const own = sections.find((heading) => heading.anchor === anchorFor(component.label));
    if (own !== undefined) return { page: page.id, anchor: own.anchor };
    const parent = components.find((each) => each.children.includes(type));
    const inherited =
      parent === undefined ? undefined : resolve(parent.type, new Set([...seen, type]));
    if (inherited?.page === page.id) return inherited;
    const name = component.label.toLowerCase();
    const named = sections.find((heading) => heading.text.toLowerCase().includes(name));
    return named === undefined ? undefined : { page: page.id, anchor: named.anchor };
  };
  const found = new Map<string, Required<HelpLink>>();
  for (const { type } of components) {
    const link = resolve(type, new Set());
    if (link !== undefined) found.set(type, link);
  }
  return found;
}

/** What {@link checkHelpPages} checks. */
export type HelpCheckInput = {
  /** Each page's file name (`export.md`) and contents; not the README. */
  readonly files: readonly { readonly name: string; readonly text: string }[];
  /**
   * Every site component in the catalogue: each must be on exactly one page, with a heading there
   * for *Help for this element* ({@link componentHelp}).
   */
  readonly components: readonly HelpComponent[];
  /** The app's name, which pages write as `{appName}` (`docs/branding.md`). */
  readonly appName: string;
  /** The app's **?** links, each of which must reach a page and heading. */
  readonly links?: readonly HelpLink[];
};

/** A page's link to another page, and maybe a heading: `pages.md#page-settings`, `#tips`. */
const PAGE_LINK = /^(?:([a-z0-9-]+)\.md)?(?:#([^#\s]+))?$/;

/**
 * What's wrong with the help pages (HP-5): front matter that doesn't parse, an `id` that's repeated
 * or isn't its file's name, a link or anchor between pages that doesn't resolve, a link outside the
 * help pages or to a plain `http://` page, a `related` page that isn't there, a component type on
 * no page, on two or with no heading there, a page that spells out the app's name, a placeholder in
 * a title or summary other than `{appName}`, raw HTML or a picture, and a **?** link that reaches
 * no page or heading.
 * Each problem is one line, starting with the file it's in. None means all is well.
 */
export function checkHelpPages(input: HelpCheckInput): readonly string[] {
  const problems: string[] = [];
  const pages = new Map<string, HelpPage>();
  for (const { name, text } of input.files) {
    let page: HelpPage;
    try {
      page = parseHelpPage(text);
    } catch (error) {
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (`${page.id}.md` !== name) problems.push(`${name}: its id is ${page.id}, not its file name`);
    if (pages.has(page.id)) problems.push(`${name}: the id ${page.id} is used by another page`);
    else pages.set(page.id, page);

    const spelled = new RegExp(`\\b${input.appName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (spelled.test(text)) problems.push(`${name}: spells out ${input.appName}; write {appName}`);
    // The Help window fills `{appName}` in a title and summary, and nothing else (#1016).
    for (const field of ["title", "summary"] as const) {
      for (const [placeholder] of page[field].matchAll(/\{[^{}\s]*\}/g)) {
        if (placeholder === "{appName}") continue;
        problems.push(
          `${name}: its ${field} has ${placeholder}, which Help doesn't fill; only {appName} is`,
        );
      }
    }
    for (const token of eachToken(page.tokens)) {
      if (token.type === "html") problems.push(`${name}: raw HTML: ${token.raw.trim()}`);
      if (token.type === "image") problems.push(`${name}: a picture: ${token.raw.trim()}`);
    }
  }

  const hasAnchor = (id: string, anchor: string | undefined) =>
    anchor === undefined || (pages.get(id)?.headings.some((h) => h.anchor === anchor) ?? false);
  for (const [id, page] of pages) {
    const name = `${id}.md`;
    for (const href of page.links) {
      // The Help window opens only https pages (5.6): plain http can be read or changed on the way.
      if (/^http:/i.test(href)) {
        problems.push(`${name}: links to a plain http page: ${href}; use https`);
        continue;
      }
      if (/^(https:|mailto:)/i.test(href)) continue;
      const link = PAGE_LINK.exec(href);
      if (link === null || href === "") {
        problems.push(`${name}: links outside the help pages: ${href}`);
        continue;
      }
      const target = link[1] ?? id;
      if (!pages.has(target)) problems.push(`${name}: links to a page that isn't there: ${href}`);
      else if (!hasAnchor(target, link[2])) {
        problems.push(`${name}: links to a heading that isn't there: ${href}`);
      }
    }
    for (const related of page.related) {
      if (!pages.has(related)) problems.push(`${name}: related page isn't there: ${related}`);
    }
  }

  const known = new Set(input.components.map(({ type }) => type));
  const on = new Map<string, string[]>();
  for (const [id, page] of pages) {
    for (const type of page.components ?? []) {
      if (!known.has(type)) problems.push(`${id}.md: lists a component that isn't one: ${type}`);
      on.set(type, [...(on.get(type) ?? []), id]);
    }
  }
  const headings = componentHelp([...pages.values()], input.components);
  for (const { type } of input.components) {
    const ids = on.get(type) ?? [];
    if (ids.length === 0) problems.push(`components: ${type} is on no page`);
    if (ids.length > 1) problems.push(`components: ${type} is on ${ids.join(" and ")}`);
    if (ids.length === 1 && !headings.has(type)) {
      problems.push(`components: ${type} has no heading on ${ids[0]}.md for Help for this element`);
    }
  }

  for (const { page, anchor } of input.links ?? []) {
    const where = anchor === undefined ? page : `${page}#${anchor}`;
    if (!pages.has(page)) problems.push(`? links: no page ${page}`);
    else if (!hasAnchor(page, anchor)) problems.push(`? links: no heading ${where}`);
  }
  return problems;
}
