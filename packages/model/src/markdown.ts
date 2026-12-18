import { escapeHtml } from "./escape.js";

/**
 * Markdown as owners write it elsewhere (6.10b, BS9-4), made into the rich text {appName} keeps: what
 * pasting Markdown into text and importing posts from Markdown give. A small converter of its own,
 * for what rich text can hold: paragraphs, bold, italic, code, links, bullet and numbered lists
 * and quotes. A heading is a bold paragraph, as rich text has no headings; anything else is its
 * text. Every piece of text is escaped, and links go only to web, email and phone addresses.
 */

/** A link's address rich text may hold: the web, email and phone. */
const SAFE_LINK = /^(?:https?:\/\/|mailto:|tel:)/i;

// Every pass over a line below is linear in its length (#974): text pasted from a web page, or a
// 1 MB post imported, can't stall the window on formatting that never closes. None of them uses
// a regular expression that can backtrack over the line, and each search only goes forward.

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

const LINE_BREAKS = /[\n\r\u2028\u2029]/g;

/** The first line break in `text` from position `from` on, or -1. */
function lineBreakFrom(text: string, from: number): number {
  LINE_BREAKS.lastIndex = from;
  return LINE_BREAKS.exec(text)?.index ?? -1;
}

/** The tags {@link emphasis} writes: what an earlier pass over the text may have left in it. */
const EMPHASIS_TAGS = ["<strong>", "</strong>", "<em>", "</em>"];

/**
 * The elements earlier {@link emphasis} passes made in escaped text (#2407), each named by where
 * its opening tag starts; -1 is the text itself, which no element holds. Two positions with the
 * same owner have only whole elements between them.
 */
type Elements = {
  /** The innermost element position `at` is in. */
  owner(at: number): number;
  /** The element `element` is in. */
  parent(element: number): number;
  /** Where `element`'s content starts, after its opening tag. */
  start(element: number): number;
  /** Where `element`'s closing tag starts: the text's length for the text itself. */
  end(element: number): number;
  /** Where `element`'s closing tag ends: -1 for the text itself. */
  after(element: number): number;
};

/** The {@link Elements} in escaped `text`, read in one pass over it. */
function elementsOf(text: string): Elements {
  const { length } = text;
  if (!text.includes("<")) {
    return {
      owner: () => -1,
      parent: () => -1,
      start: () => 0,
      end: () => length,
      after: () => -1,
    };
  }
  const owners = new Int32Array(length).fill(-1);
  const parents = new Int32Array(length).fill(-1);
  const starts = new Int32Array(length);
  const ends = new Int32Array(length).fill(length);
  const afters = new Int32Array(length).fill(-1);
  const open: number[] = [];
  for (let at = 0; at < length; ) {
    const tag =
      text.charAt(at) === "<" ? EMPHASIS_TAGS.find((t) => text.startsWith(t, at)) : undefined;
    if (tag === undefined) {
      owners[at] = open.at(-1) ?? -1;
      at += 1;
      continue;
    }
    if (tag.startsWith("</")) {
      // The passes write whole elements, so a closing tag always has one open.
      const opened = open.pop();
      if (opened !== undefined) {
        ends[opened] = at;
        afters[opened] = at + tag.length;
      }
    } else {
      parents[at] = open.at(-1) ?? -1;
      starts[at] = at + tag.length;
      open.push(at);
    }
    at += tag.length;
  }
  /** `values`' entry for `element`; `none` for the text itself. */
  const read = (values: Int32Array, element: number, none: number) =>
    element === -1 ? none : (values[element] ?? none);
  return {
    owner: (at) => owners[at] ?? -1,
    parent: (element) => read(parents, element, -1),
    start: (element) => read(starts, element, 0),
    end: (element) => read(ends, element, length),
    after: (element) => read(afters, element, -1),
  };
}

/**
 * The emphasis `mark` (`**`, `__`, `*` or `_`) makes in `text`, as `tag`: from a mark followed by
 * a non-space to the nearest mark after it that follows one, on one line; a mark left open is
 * text. `flanked` (for `*` and `_`) asks that neither mark touch a letter, a digit or another of
 * its own, so `snake_case` and `2*3*4` stay as written.
 *
 * What it makes nests in the elements earlier passes made, never crossing one (#2407): the two
 * marks are in the same element. A mark right after an element's opening tag may open around the
 * element instead, and one right after its closing tag may close in it, so `***a***`, whose `**`
 * pass left `<strong>*a</strong>*`, is `<strong><em>a</em></strong>`.
 *
 * A run of the mark is one delimiter run, as in CommonMark (#2416): one followed by a space can't
 * open, and one right after a space can't close, so a form's `Sign: ____ date: ____` stays as
 * written. And it wraps something other than its own mark: a run with nothing between, as a fill-in
 * blank's `______` or `******`, stays text. Something is any character except this pass's mark.
 * Spaces aren't something. A whole earlier element is something, whatever its text, so `_**_**_`
 * is `<em><strong>_</strong></em>`, as in CommonMark (#2492). An element the mark opens inside
 * isn't, so `**__**__` stays `<strong>__</strong>__`.
 */
function emphasis(text: string, mark: string, tag: "strong" | "em", flanked: boolean): string {
  if (!text.includes(mark)) return text;
  const { length } = text;
  const size = mark.length;
  const markCode = mark.charCodeAt(0);
  /** Whether the character at `at` leaves a mark apart, as `flanked` asks. */
  const apart = (at: number) => {
    if (!flanked) return true;
    const code = text.charCodeAt(at);
    return code !== markCode && !isWord(code);
  };
  const elements = elementsOf(text);
  // How many characters before each position are something to wrap: not the mark, not a space and
  // not a tag's own markup (an element's text is). An earlier element counts once more, at its
  // opening tag, so a pair around it holds something whatever its text is (#2492); a mark inside
  // the element starts after that tag. Counted once, so a pair's check is a subtraction and the
  // pass stays linear (#974).
  const something = new Int32Array(length + 1);
  for (let at = 0, tagEnds = 0; at < length; at++) {
    let opensElement = false;
    if (at >= tagEnds && text.charAt(at) === "<") {
      const tag = EMPHASIS_TAGS.find((t) => text.startsWith(t, at));
      if (tag !== undefined) {
        tagEnds = at + tag.length;
        opensElement = !tag.startsWith("</");
      }
    }
    const code = text.charCodeAt(at);
    const counts = opensElement || (at >= tagEnds && code !== markCode && !isSpace(code));
    something[at + 1] = (something[at] ?? 0) + (counts ? 1 : 0);
  }
  // Where each run of the mark's character ends, and where it starts: a run is one delimiter run,
  // so one followed by a space can't open and one right after a space can't close. Each found once.
  const runEnd = new Int32Array(length + 1).fill(length);
  for (let at = length - 1; at >= 0; at--) {
    runEnd[at] = text.charCodeAt(at) === markCode ? (runEnd[at + 1] ?? length) : at;
  }
  const runStart = new Int32Array(length);
  for (let at = 0; at < length; at++) {
    const inRun =
      at > 0 && text.charCodeAt(at) === markCode && text.charCodeAt(at - 1) === markCode;
    runStart[at] = inRun ? (runStart[at - 1] ?? at) : at;
  }
  /** Whether the run of marks at `at` is followed by something that isn't a space. */
  const runOpens = (at: number) => {
    const after = runEnd[at] ?? length;
    return after < length && !isSpace(text.charCodeAt(after));
  };
  /** Whether `text` from `from` to `to` holds something to wrap. */
  const holdsSomething = (from: number, to: number) =>
    (something[to] ?? 0) > (something[from] ?? 0);
  /**
   * The first mark from `from` on that closes one in element `owner`: in it, or right after its
   * closing tag; `length` if none does. The search stops where the element ends.
   */
  const closeIn = (owner: number, from: number) => {
    const end = elements.end(owner);
    let close = text.indexOf(mark, from);
    while (
      close !== -1 &&
      close < end &&
      (elements.owner(close) !== owner ||
        isSpace(text.charCodeAt(close - 1)) ||
        isSpace(text.charCodeAt((runStart[close] ?? close) - 1)) ||
        !apart(close + size))
    ) {
      close = text.indexOf(mark, close + 1);
    }
    if (close !== -1 && close < end) return close;
    const after = elements.after(owner);
    // Something between the mark and the element's end, as opening around an element asks too.
    return after >= from &&
      end >= from &&
      text.startsWith(mark, after) &&
      !isSpace(text.charCodeAt(end - 1)) &&
      apart(after + size)
      ? after
      : length;
  };
  // The first closing mark in each element, and the first line break, from where they were last
  // looked for: each is looked for only past the one found before, as the marks that open come in
  // order. So each position is searched once for each element it is in, and elements nest only as
  // deep as the passes before this one.
  const closes = new Map<number, number>();
  const nearestClose = (owner: number, from: number) => {
    let close = closes.get(owner) ?? -1;
    if (close < from) {
      close = closeIn(owner, from);
      closes.set(owner, close);
    }
    return close;
  };
  let lineBreak = -1;
  let out = "";
  let from = 0;
  for (let at = text.indexOf(mark); at !== -1; ) {
    const first = at + size;
    // Its text is a character at least, ends before the line does, and is in one element.
    if (first < length && !isSpace(text.charCodeAt(first)) && runOpens(at)) {
      let owner = elements.owner(at);
      let close = apart(at - 1) ? nearestClose(owner, first + 1) : length;
      // Where the element it makes opens: at the mark, or before the element the mark starts, if
      // it closes only outside that one (and that one has more in it than the mark).
      let opens = at;
      if (
        close === length &&
        owner !== -1 &&
        at === elements.start(owner) &&
        first < elements.end(owner) &&
        apart(owner - 1)
      ) {
        opens = owner;
        owner = elements.parent(owner);
        close = nearestClose(owner, first + 1);
      }
      if (lineBreak < first) {
        const found = lineBreakFrom(text, first);
        lineBreak = found === -1 ? length : found;
      }
      // Where it closes: at the mark, or, for a mark right after an element, before that one's
      // closing tag.
      const closing = elements.owner(close) === owner ? close : elements.end(owner);
      if (
        close < length &&
        lineBreak >= close &&
        // What it wraps after the mark: before it there's at most the element's opening tag.
        holdsSomething(first, closing)
      ) {
        out +=
          `${text.slice(from, opens)}<${tag}>${text.slice(opens, at)}` +
          `${text.slice(first, closing)}</${tag}>${text.slice(closing, close)}`;
        from = close + size;
        at = text.indexOf(mark, from);
        continue;
      }
    }
    at = text.indexOf(mark, at + 1);
  }
  return out + text.slice(from);
}

/** Bold and italic in escaped text. */
function formatted(text: string): string {
  const bold = emphasis(emphasis(text, "**", "strong", false), "__", "strong", false);
  return emphasis(emphasis(bold, "*", "em", true), "_", "em", true);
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
    // Escaped, as it is formatted: a `<strong>` written in the text isn't an element.
    const escaped = escapeHtml(line);
    return link || emphasis(escaped, "**", "strong", false) !== escaped;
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
