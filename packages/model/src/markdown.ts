import { escapeHtml } from "./escape.js";

/**
 * Markdown as owners write it elsewhere (6.10b, BS9-4), made into the rich text {appName} keeps: what
 * pasting Markdown into text and importing posts from Markdown give. A small converter of its own,
 * for what rich text can hold: paragraphs, bold, italic, code, links, bullet and numbered lists
 * and quotes. A heading is a bold paragraph, as rich text has no headings; anything else is its
 * text. Every piece of text is escaped, and links go only to web, email and phone addresses.
 *
 * Bold and italic are CommonMark's, but for what {@link flanking} keeps as owners mean it, and two
 * more: italics go inside bold where the same marks make both, and no pair crosses a line break.
 */

/** A link's address rich text may hold: the web, email and phone. */
const SAFE_LINK = /^(?:https?:\/\/|mailto:|tel:)/i;

// Every pass over a line below is linear in its length (#974): text pasted from a web page, or a
// 1 MB post imported, can't stall the window on formatting that never closes. None of them uses
// a regular expression that can backtrack over the line, and none searches the same part of it
// again and again.

/** Whether character `code` is a space, as `\s` has it: `NaN`, past either end, isn't. */
function isSpace(code: number): boolean {
  if (code > 32 && code < 160) return false;
  return (
    code === 32 ||
    (code >= 9 && code <= 13) ||
    code === 160 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/** Whether character `code` is a letter, digit or `_`, as `\w` has it. */
const isWord = (code: number) =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 95;

/** Whether character `code` ends a line, as `.` has it. */
const isLineBreak = (code: number) =>
  code === 10 || code === 13 || code === 0x2028 || code === 0x2029;

/** Every position from `from` on, in a text `length` long: -1 past its end. */
const everyPosition = (length: number) => (from: number) => (from < length ? from : -1);

/**
 * A search of `text` for the first position at or after the one asked that `found` says is one,
 * else `text.length`: asked of positions that never go back, it reads each character once.
 * `next` gives the first position worth asking `found` about from a position on (-1 for none),
 * every one unless it's given.
 */
function searchForward(
  text: string,
  found: (at: number) => boolean,
  next: (from: number) => number = everyPosition(text.length),
): (from: number) => number {
  let last = -1;
  let searched = 0;
  return (from) => {
    if (last >= from) return last;
    for (let at = next(Math.max(from, searched)); at !== -1; at = next(at + 1)) {
      if (found(at)) {
        last = at;
        searched = at + 1;
        return at;
      }
    }
    last = text.length;
    searched = text.length;
    return last;
  };
}

/** What a pair of marks makes: bold or italics. */
type Emphasis = "strong" | "em";

/** What a run of marks may do, by the characters beside it: see {@link flanking}. */
type Flanking = {
  readonly opens: boolean;
  readonly closes: boolean;
  /** Whether CommonMark's rule of 3 ({@link pairs}) holds for it where it opens, and closes. */
  readonly opensByThree: boolean;
  readonly closesByThree: boolean;
  /** Whether it opens, and closes, only by our looser rule for two or more `*`: for bold alone. */
  readonly opensLoosely: boolean;
  readonly closesLoosely: boolean;
};

/**
 * A run of `*` or `_` in a line's text, one delimiter run as CommonMark has it, and what
 * {@link pairRuns} finds it opens and closes.
 */
type Run = Flanking & {
  readonly code: number;
  readonly at: number;
  readonly length: number;
  /** The character after it; "" at the text's end. */
  readonly after: string;
  /** Whether it is a footnote's mark, by {@link isFootnotePair}: it stays text and opens nothing. */
  footnote: boolean;
  /** The marks no pair has used, which stay text. */
  left: number;
  /** What it closes, innermost first, before its marks left over. */
  readonly closers: Emphasis[];
  /** What it opens, innermost first, after its marks left over. */
  readonly openers: Emphasis[];
  /** The nearest run before it that may still open. */
  before: Run | undefined;
};

const ASTERISK = 42;
const UNDERSCORE = 95;

/** Punctuation and symbols, and the characters that hold code and links aside ({@link inlineMarkdown}). */
const PUNCTUATION = /^[\p{P}\p{S}\uE000\uE001]$/u;

/**
 * What bold straight after a letter or digit may start with (#2825): what starts something, not
 * what ends or separates. An opening bracket or quotation mark, by its Unicode kind, a straight
 * one, a currency sign, an emoji or other symbol, `¡`, `¿`, `@` or `#` (full-width too), or code
 * or a link held aside.
 */
const STARTS = /^[\p{Ps}\p{Pi}\p{Sc}\p{So}\p{Extended_Pictographic}"'＂＇¡¿@#＠＃\uE000\uE001]$/u;

/** The whole character that ends before position `at`, an emoji's two halves as one; "" for none. */
function characterBefore(text: string, at: number): string {
  const half = text.charCodeAt(at - 1);
  return text.slice(Math.max(0, half >= 0xdc00 && half <= 0xdfff ? at - 2 : at - 1), at);
}

/** The whole character at position `at`, an escaped `"` as itself; "" at the text's end. */
function characterAt(text: string, at: number): string {
  if (text.startsWith("&quot;", at)) return '"';
  const code = text.codePointAt(at);
  return code === undefined ? "" : String.fromCodePoint(code);
}

/**
 * Whether a run of `length` marks `code` may open and close, by the characters beside it ("" at
 * the text's ends): CommonMark's rules, but for two that keep what owners write as they mean it.
 * - One `*` beside an unaccented letter or digit is no italics from outside it, so `2*3*4` stays
 *   as written.
 * - Two or more `*` beside punctuation open and close against a letter too, so `**Hours:**Mon` is
 *   bold. That is for bold alone ({@link pairs}), so `Adults £10***, children £5*` stays as
 *   written, and not for a footnote's marks ({@link isFootnotePair}).
 * The rule of 3 is for a run that could both open and close by CommonMark's own rules, whatever
 * these two make of it, and for what only the second lets a run do.
 */
function flanking(code: number, length: number, before: string, after: string): Flanking {
  const isEdge = (character: string) => character === "" || isSpace(character.charCodeAt(0));
  const isMark = (character: string) => character === "*" || character === "_";
  const isLetter = (character: string) => character !== "_" && isWord(character.charCodeAt(0));
  const [edgeBefore, edgeAfter] = [isEdge(before), isEdge(after)];
  const [punctuationBefore, punctuationAfter] = [PUNCTUATION.test(before), PUNCTUATION.test(after)];
  const left = !edgeAfter && (!punctuationAfter || edgeBefore || punctuationBefore);
  const right = !edgeBefore && (!punctuationBefore || edgeAfter || punctuationAfter);
  const loosely = { opensLoosely: !left, closesLoosely: !right };
  if (code === UNDERSCORE) {
    const opens = left && (!right || punctuationBefore);
    const closes = right && (!left || punctuationAfter);
    return { opens, closes, opensByThree: closes, closesByThree: opens, ...loosely };
  }
  const rules = { opensByThree: right || !left, closesByThree: left || !right, ...loosely };
  if (length === 1) {
    return { opens: left && !isLetter(before), closes: right && !isLetter(after), ...rules };
  }
  return {
    opens: left || (!edgeAfter && !isMark(after)),
    closes: right || (!edgeBefore && !isMark(before)),
    ...rules,
  };
}

/**
 * Whether `opener` and `closer` are a pair, by CommonMark's rule of 3: where it holds for either,
 * lengths that add up to a multiple of 3 don't pair, unless each is a multiple itself. And one
 * that opens or closes loosely pairs only while both have the two marks bold takes.
 */
const pairs = (opener: Run, closer: Run) =>
  opener.code === closer.code &&
  (!(opener.opensLoosely || closer.closesLoosely) || (opener.left > 1 && closer.left > 1)) &&
  (!(opener.opensByThree || closer.closesByThree) ||
    (opener.length + closer.length) % 3 !== 0 ||
    opener.length % 3 === 0);

/**
 * Whether `opener` and `closer`, a pair, are a footnote's mark used twice and not bold (#2825):
 * where the opener is one only by our looser rule, and what follows it doesn't start anything, as
 * in `£10**, children £5**`, or follows both alike, as in `£10**(adults), £5**(children)`.
 */
const isFootnotePair = (opener: Run, closer: Run) =>
  opener.opensLoosely &&
  (!STARTS.test(opener.after) || (closer.opensLoosely && closer.after === opener.after));

/**
 * The runs of marks in `text`, paired as CommonMark pairs them (#2508), in one pass: each that can
 * close looks back for the nearest that can open, two marks from each making bold and one italics,
 * and what is open between them stays text. So elements only nest, and none is around nothing. No
 * pair crosses a line break.
 */
function pairRuns(text: string): Run[] {
  const runs: Run[] = [];
  // The nearest run that may still open: each run holds the one before it.
  let last: Run | undefined;
  // How far back a closer of each kind has found no opener, so no search goes there again: this
  // keeps the pass linear (#974). A kind is all that decides whether a pair can be made.
  const searched = new Map<string, number>();
  const pair = (closer: Run) => {
    const { code, length, closesByThree, closesLoosely } = closer;
    while (closer.left > 0) {
      const kind = `${code} ${length % 3} ${closesByThree} ${closesLoosely} ${closer.left > 1}`;
      const stop = searched.get(kind) ?? -1;
      let opener = closer.before;
      while (
        opener !== undefined &&
        opener.at > stop &&
        (opener.footnote || !pairs(opener, closer))
      ) {
        opener = opener.before;
      }
      if (opener === undefined || opener.at <= stop) {
        searched.set(kind, closer.before?.at ?? -1);
        return;
      }
      if (isFootnotePair(opener, closer)) {
        // Both stay text, and neither is left to pair with a mark after them, which has its own.
        opener.footnote = true;
        closer.footnote = true;
        return;
      }
      // Every pair the two make at once: italics inside the bold, as the text editor writes them,
      // and one bold however many twos there are.
      const used = Math.min(opener.left, closer.left);
      const makes: Emphasis[] = [];
      if (used % 2 === 1) makes.push("em");
      if (used > 1) makes.push("strong");
      opener.openers.push(...makes);
      closer.closers.push(...makes);
      opener.left -= used;
      closer.left -= used;
      closer.before = opener.left === 0 ? opener.before : opener;
    }
  };
  for (let at = 0; at < text.length; ) {
    const code = text.charCodeAt(at);
    if (isLineBreak(code)) last = undefined;
    if (code !== ASTERISK && code !== UNDERSCORE) {
      at += 1;
      continue;
    }
    let end = at + 1;
    while (text.charCodeAt(end) === code) end += 1;
    const length = end - at;
    const after = characterAt(text, end);
    const run: Run = {
      code,
      at,
      length,
      ...flanking(code, length, characterBefore(text, at), after),
      after,
      footnote: false,
      left: length,
      closers: [],
      openers: [],
      before: last,
    };
    runs.push(run);
    if (run.closes) pair(run);
    last = run.opens && run.left > 0 && !run.footnote ? run : run.before;
    at = end;
  }
  return runs;
}

/**
 * Bold and italic in escaped text. Bold in bold, or italics in italics, is written once, as it
 * looks the same: so its elements nest two deep at most, however many marks there are.
 */
function formatted(text: string): string {
  let out = "";
  let from = 0;
  const depth = { strong: 0, em: 0 };
  for (const run of pairRuns(text)) {
    const end = run.at + run.length;
    out += text.slice(from, run.at);
    for (const tag of run.closers) {
      depth[tag] -= 1;
      if (depth[tag] === 0) out += `</${tag}>`;
    }
    out += text.slice(end - run.left, end);
    for (const tag of run.openers.reverse()) {
      if (depth[tag] === 0) out += `<${tag}>`;
      depth[tag] += 1;
    }
    from = end;
  }
  return out + text.slice(from);
}

/**
 * The links in `text`, `[label](address)` or `[label](address "title")`, each replaced by what
 * `link` makes of its label and address; the rest as it is.
 */
function replaceLinks(text: string, link: (label: string, href: string) => string): string {
  if (!text.includes("](")) return text;
  const { length } = text;
  /** A search for `character`, by `indexOf`. */
  const searchFor = (character: string) =>
    searchForward(
      text,
      () => true,
      (from) => text.indexOf(character, from),
    );
  const closeBracket = searchFor("]");
  // Where an address ends: at a `)` or a space.
  const addressEnd = searchForward(
    text,
    (from) => text.charAt(from) === ")" || isSpace(text.charCodeAt(from)),
  );
  const nonSpace = searchForward(text, (from) => !isSpace(text.charCodeAt(from)));
  const quote = searchFor('"');
  /** The `)` that ends a link whose address starts at `href`, or -1 if none does. */
  const linkEnd = (href: number, end: number) => {
    if (end === href || end === length) return -1;
    if (text.charAt(end) === ")") return end;
    // A title, in quotes, after the address.
    const open = nonSpace(end);
    if (text.charAt(open) !== '"') return -1;
    const close = quote(open + 1);
    return text.charAt(close + 1) === ")" ? close + 1 : -1;
  };
  let out = "";
  let from = 0;
  for (let open = text.indexOf("["); open !== -1; ) {
    const label = closeBracket(open + 1);
    if (label > open + 1 && label < length && text.charAt(label + 1) === "(") {
      const href = label + 2;
      const hrefEnd = addressEnd(href);
      const end = linkEnd(href, hrefEnd);
      if (end !== -1) {
        out +=
          text.slice(from, open) + link(text.slice(open + 1, label), text.slice(href, hrefEnd));
        from = end + 1;
        open = text.indexOf("[", from);
        continue;
      }
    }
    open = text.indexOf("[", open + 1);
  }
  return out + text.slice(from);
}

/**
 * One line's inline Markdown as rich text: `code`, [links](https://…), **bold** and *italic*
 * (or `__bold__` and `_italic_`). Code is kept as written, with no formatting in it.
 */
export function inlineMarkdown(line: string): string {
  // Characters for no text (Unicode's private use) hold code and links aside while it's formatted.
  const codes: string[] = [];
  // Code first, so nothing in it is formatting; held aside by its number until the end.
  let text = line.replace(/[\uE000\uE001]/g, "").replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\uE000${codes.length - 1}\uE000`;
  });
  const links: string[] = [];
  text = replaceLinks(text, (label, href) => {
    const inner = formatted(escapeHtml(label));
    links.push(SAFE_LINK.test(href) ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner);
    return `\uE001${links.length - 1}\uE001`;
  });
  text = formatted(escapeHtml(text));
  return text
    .replace(/\uE001(\d+)\uE001/g, (_, n: string) => links[Number(n)] ?? "")
    .replace(/\uE000(\d+)\uE000/g, (_, n: string) => codes[Number(n)] ?? "");
}

/**
 * The most of one paragraph that is formatted: a backstop (#974) for a paragraph longer still,
 * whose text past it is kept, unformatted.
 */
const INLINE_MAX = 10_000;

/** `text`'s inline Markdown, for its first {@link INLINE_MAX} characters. */
function inlineCapped(text: string): string {
  if (text.length <= INLINE_MAX) return inlineMarkdown(text);
  // Not between the halves of a character written as two (an emoji).
  const cut = /[\uD800-\uDBFF]/.test(text.charAt(INLINE_MAX - 1)) ? INLINE_MAX - 1 : INLINE_MAX;
  return inlineMarkdown(text.slice(0, cut)) + escapeHtml(text.slice(cut));
}

/**
 * The heading `line` is, `# Title` to `###### Title`: its level (1 for `#`) and its text, without
 * the `#`s that may close it; undefined if it isn't one.
 */
export function markdownHeading(
  line: string,
): { readonly level: number; readonly text: string } | undefined {
  let level = 0;
  while (line.charAt(level) === "#") level += 1;
  if (level === 0 || level > 6 || !isSpace(line.charCodeAt(level))) return undefined;
  let start = level;
  while (isSpace(line.charCodeAt(start))) start += 1;
  // Without the spaces, closing `#`s and spaces after its text, from the end.
  let end = line.length;
  while (end > start && isSpace(line.charCodeAt(end - 1))) end -= 1;
  while (end > start && line.charAt(end - 1) === "#") end -= 1;
  while (end > start && isSpace(line.charCodeAt(end - 1))) end -= 1;
  // Not a heading if its text goes past a line's end, as `.` doesn't.
  for (let at = start; at < end; at += 1) {
    if (isLineBreak(line.charCodeAt(at))) return undefined;
  }
  return { level, text: line.slice(start, end) };
}

const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}\d{1,9}[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
/** The `>`s a quoted line starts with, at any depth. */
const QUOTE_MARKS = /^(?:\s{0,3}>\s?)+/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;

/**
 * How deep quotes go in each other (#974): a line quoted deeper is in the deepest, which keeps a
 * line of a thousand `>`s from running out of stack.
 */
const QUOTE_DEPTH = 16;

/** Markdown, `markdown`, as rich text (see the module's comment). Empty for empty Markdown. */
export function markdownToRichText(markdown: string): string {
  return blocksOf(markdown, 0);
}

/** Markdown's blocks as rich text, `depth` quotes deep. */
function blocksOf(markdown: string, depth: number): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let list: { readonly tag: "ul" | "ol"; readonly items: string[] } | undefined;
  let quote: string[] = [];
  const closeParagraph = () => {
    if (paragraph.length > 0) blocks.push(`<p>${inlineCapped(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (list !== undefined) {
      const items = list.items.map((item) => `<li><p>${inlineCapped(item)}</p></li>`);
      blocks.push(`<${list.tag}>${items.join("")}</${list.tag}>`);
    }
    list = undefined;
  };
  const closeQuote = () => {
    if (quote.length > 0) {
      blocks.push(`<blockquote>${blocksOf(quote.join("\n"), depth + 1)}</blockquote>`);
    }
    quote = [];
  };
  const closeAll = () => {
    closeParagraph();
    closeList();
    closeQuote();
  };
  for (const written of lines) {
    const quoted = QUOTE.exec(written);
    if (quoted !== null && depth < QUOTE_DEPTH) {
      closeParagraph();
      closeList();
      quote.push(quoted[1] ?? "");
      continue;
    }
    // In the deepest quote, a line quoted deeper still is its text.
    const line = quoted === null ? written : written.replace(QUOTE_MARKS, "");
    closeQuote();
    if (line.trim() === "" || RULE.test(line)) {
      closeAll();
      continue;
    }
    const heading = markdownHeading(line);
    if (heading !== undefined) {
      closeAll();
      // A heading with no text is none: no bold paragraph around nothing (#2416).
      const text = inlineCapped(heading.text);
      if (text !== "") blocks.push(`<p><strong>${text}</strong></p>`);
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet === null ? NUMBERED.exec(line) : null;
    const item = bullet ?? numbered;
    if (item !== null) {
      closeParagraph();
      const tag = bullet === null ? "ol" : "ul";
      if (list?.tag !== tag) {
        closeList();
        list = { tag, items: [] };
      }
      list.items.push(item[1] ?? "");
      continue;
    }
    if (list !== undefined && /^\s{2,}\S/.test(line)) {
      // A list item's text going on, indented, on the next line.
      const last = list.items.length - 1;
      list.items[last] = `${list.items[last] ?? ""} ${line.trim()}`;
      continue;
    }
    closeList();
    paragraph.push(line.trim());
  }
  closeAll();
  return blocks.join("");
}

/**
 * Whether plain text pasted into rich text reads as Markdown worth converting: a heading, a list,
 * a quote, bold, a link or code. Plain sentences are pasted as they are.
 */
export function looksLikeMarkdown(text: string): boolean {
  return text.split(/\r?\n/).some((line) => {
    if (markdownHeading(line) !== undefined || BULLET.test(line) || NUMBERED.test(line)) {
      return true;
    }
    if (QUOTE.test(line) || /`[^`]+`/.test(line)) return true;
    let link = false;
    replaceLinks(line, () => {
      link = true;
      return "";
    });
    if (link) return true;
    // Bold written `**`, looked for as far as a paragraph is formatted.
    return (
      line.includes("**") &&
      pairRuns(line.slice(0, INLINE_MAX)).some(
        (run) => run.code === ASTERISK && run.closers.includes("strong"),
      )
    );
  });
}

/** A Markdown file's front matter, `---` lines around `key: value` pairs, and the rest. */
export type FrontMatter = {
  readonly data: Readonly<Record<string, string>>;
  readonly body: string;
};

/**
 * The front matter of `text`, if it starts with one: each `key: value` (keys in lower case, values
 * without their quotes, a list such as `[News, Events]` as `News, Events`), and the text after it.
 */
export function frontMatter(text: string): FrontMatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (match === null) return { data: {}, body: text };
  const data: Record<string, string> = {};
  let listKey: string | undefined;
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item !== null && listKey !== undefined) {
      // A list written one item a line, under its key.
      const value = unquote(item[1] ?? "");
      data[listKey] = data[listKey] === "" ? value : `${data[listKey]}, ${value}`;
      continue;
    }
    const pair = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (pair === null) continue;
    const key = (pair[1] ?? "").toLowerCase();
    const raw = (pair[2] ?? "").trim();
    listKey = raw === "" ? key : undefined;
    const list = /^\[(.*)\]$/.exec(raw);
    data[key] =
      list === null
        ? unquote(raw)
        : (list[1] ?? "")
            .split(",")
            .map((each) => unquote(each.trim()))
            .filter((each) => each !== "")
            .join(", ");
  }
  return { data, body: text.slice(match[0].length) };
}

const unquote = (value: string) => value.replace(/^(["'])(.*)\1$/, "$2");
