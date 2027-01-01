import { isExternalUrl, type SiteDoc } from "@webforge/model";

/**
 * The outside files a site's own code loads (C8, 3.9): what Site Check stops the export for unless
 * Settings allow their address, since a site that loads nothing from elsewhere works from any folder
 * or host, and from disk. Links to other websites (`<a href>`) aren't files the page loads, and are
 * fine.
 */

/** What an outside file is, by how the code loads it. */
type ExternalKind = "script" | "style" | "font" | "image" | "media" | "frame" | "other";

/** An outside file the code loads: its address as written, and what it is. */
export type ExternalResource = { readonly url: string; readonly kind: ExternalKind };

/** An outside file, and where in the code its address is written (`to` exclusive). */
export type PlacedResource = ExternalResource & { readonly from: number; readonly to: number };

/** What a file is by its name's extension, for an address a script or a stylesheet names. */
function kindByExtension(url: string): ExternalKind | undefined {
  const path = url.split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (/\.m?js$/.test(path)) return "script";
  if (/\.css$/.test(path)) return "style";
  if (/\.(?:woff2?|ttf|otf|eot)$/.test(path)) return "font";
  if (/\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(path)) return "image";
  if (/\.(?:mp4|webm|ogg|mp3|wav|m4a|vtt)$/.test(path)) return "media";
  return undefined;
}

/** `found`, each address once, the first kind it was found as, without its places. */
export function eachAddress(found: readonly ExternalResource[]): ExternalResource[] {
  const seen = new Map<string, ExternalResource>();
  for (const { url, kind } of found) {
    if (!seen.has(url)) seen.set(url, { url, kind });
  }
  return [...seen.values()];
}

/** `found`, its places counted from `by` further on: what was read was part of a longer text. */
const moved = (found: readonly PlacedResource[], by: number): PlacedResource[] =>
  found.map((each) => ({ ...each, from: each.from + by, to: each.to + by }));

/**
 * `text` at `at` as an outside file, without the spaces around it, or nothing when it's no address
 * of another website.
 */
function placed(text: string, at: number, kind: ExternalKind): PlacedResource[] {
  const url = text.trim();
  if (!isExternalUrl(url)) return [];
  const from = at + text.length - text.trimStart().length;
  return [{ url, kind, from, to: from + url.length }];
}

/**
 * CSS as a browser reads it, as far as what it loads goes (#975): strings, `url()`s, functions, at-
 * rules and brackets, each with its escapes read (`\75rl(` is `url(`, `\2f\2f` is `//`), and comments
 * left out. Anything else is skipped. Each character is read once.
 */
type CssToken =
  | (CssText & { readonly type: "string" })
  | (CssText & { readonly type: "url" })
  | { readonly type: "function"; readonly name: string }
  | { readonly type: "at"; readonly name: string }
  | { readonly type: "open" | "close"; readonly bracket: string }
  | { readonly type: "end" };

/** A string's or an address's text with its escapes read, and where it is, as it's written. */
type CssText = { readonly value: string; readonly from: number; readonly to: number };

/** Whether character `code` may start a name: a letter, `_`, `-` or anything past ASCII. */
const isNameStart = (code: number) =>
  (code >= 97 && code <= 122) ||
  (code >= 65 && code <= 90) ||
  code === 95 ||
  code === 45 ||
  code >= 128;

/** Whether character `code` may go on a name: as {@link isNameStart}, or a digit. */
const isNameCode = (code: number) => isNameStart(code) || (code >= 48 && code <= 57);

const isHex = (code: number) =>
  (code >= 48 && code <= 57) || (code >= 97 && code <= 102) || (code >= 65 && code <= 70);

const isNewline = (code: number) => code === 10 || code === 12 || code === 13;

const isCssSpace = (code: number) => code === 32 || code === 9 || isNewline(code);

/** The tokens of `css` that say what it loads. */
function cssTokens(css: string): CssToken[] {
  const tokens: CssToken[] = [];
  let at = 0;
  /** The escape at `at`, after its `\`: the character it stands for, read past. */
  const escaped = (): string => {
    let hex = "";
    while (hex.length < 6 && isHex(css.charCodeAt(at))) hex += css.charAt(at++);
    if (hex === "") return at < css.length ? css.charAt(at++) : "";
    // One space after the digits is part of the escape.
    if (isCssSpace(css.charCodeAt(at))) at += css.startsWith("\r\n", at) ? 2 : 1;
    const point = Number.parseInt(hex, 16);
    return point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)
      ? "\uFFFD"
      : String.fromCodePoint(point);
  };
  /** Whether a `\` at `from` starts an escape: one before a line break doesn't. */
  const escapes = (from: number) =>
    css.charAt(from) === "\\" && !isNewline(css.charCodeAt(from + 1));
  const name = (): string => {
    let read = "";
    for (;;) {
      if (escapes(at)) {
        at += 1;
        read += escaped();
      } else if (isNameCode(css.charCodeAt(at))) {
        read += css.charAt(at++);
      } else {
        return read;
      }
    }
  };
  const string = (quote: string): CssText => {
    const from = at;
    let read = "";
    while (at < css.length) {
      const character = css.charAt(at);
      if (character === quote) {
        at += 1;
        return { value: read, from, to: at - 1 };
      }
      // A line break ends a string left open, as a browser reads it.
      if (isNewline(css.charCodeAt(at))) break;
      at += 1;
      if (character !== "\\") read += character;
      else if (isNewline(css.charCodeAt(at))) at += css.startsWith("\r\n", at) ? 2 : 1;
      else read += escaped();
    }
    return { value: read, from, to: at };
  };
  /** An unquoted `url(…)`'s address, after its `(` and any spaces, to its `)`. */
  const unquotedUrl = (): CssText => {
    const from = at;
    let read = "";
    while (at < css.length) {
      const character = css.charAt(at);
      if (character === ")") break;
      at += 1;
      if (character === "\\" && !isNewline(css.charCodeAt(at))) read += escaped();
      else read += character;
    }
    const to = at;
    at += 1;
    return { value: read, from, to };
  };
  while (at < css.length) {
    const character = css.charAt(at);
    const code = css.charCodeAt(at);
    if (css.startsWith("/*", at)) {
      const end = css.indexOf("*/", at + 2);
      at = end === -1 ? css.length : end + 2;
    } else if (character === '"' || character === "'") {
      at += 1;
      tokens.push({ type: "string", ...string(character) });
    } else if (character === "@") {
      at += 1;
      tokens.push({ type: "at", name: name().toLowerCase() });
    } else if (escapes(at) || isNameStart(code)) {
      const read = name().toLowerCase();
      if (css.charAt(at) !== "(") continue;
      at += 1;
      if (read === "url") {
        while (isCssSpace(css.charCodeAt(at))) at += 1;
        const next = css.charAt(at);
        if (next !== '"' && next !== "'") {
          tokens.push({ type: "url", ...unquotedUrl() });
          continue;
        }
      }
      tokens.push({ type: "function", name: read });
    } else if (character === "(" || character === "[" || character === "{") {
      at += 1;
      tokens.push({ type: "open", bracket: character });
    } else if (character === ")" || character === "]" || character === "}") {
      at += 1;
      tokens.push({ type: "close", bracket: character });
    } else if (character === ";") {
      at += 1;
      tokens.push({ type: "end" });
    } else {
      at += 1;
    }
  }
  return tokens;
}

/**
 * Each outside file `css` loads, where it's written (C8, #975): stylesheets it imports, and the fonts and images it
 * names in `url()`, or in quotes in `image-set()`, `src()` or any other function, however its
 * escapes write them. A string outside a function (`content: "…"`, a font's name, an attribute
 * selector's value) loads nothing.
 */
function placedInCss(css: string): PlacedResource[] {
  const found: PlacedResource[] = [];
  /** The functions and brackets open, innermost last: a function by its name, a bracket as it is. */
  const open: string[] = [];
  /** How deep in braces the `@font-face` rule being read starts, or -1 outside one. */
  let fontFace = -1;
  let braces = 0;
  let fontFaceNext = false;
  let importing = false;
  const add = ({ value, from, to }: CssText, kind?: ExternalKind) => {
    const url = value.trim();
    if (!isExternalUrl(url)) return;
    const written = css.slice(from, to);
    found.push({
      url,
      kind: kind ?? (fontFace !== -1 ? "font" : (kindByExtension(url) ?? "image")),
      from: from + written.length - written.trimStart().length,
      to: from + written.trimEnd().length,
    });
  };
  for (const token of cssTokens(css)) {
    switch (token.type) {
      case "at":
        importing = token.name === "import";
        fontFaceNext = token.name === "font-face";
        break;
      case "string": {
        const inside = open.at(-1);
        if (importing && inside === undefined) add(token, "style");
        else if (inside === "url") add(token, importing ? "style" : undefined);
        // In `image-set()`, `src()` or another function; not in brackets or plain parentheses
        // that a selector or a condition has.
        else if (inside !== undefined && inside !== "[" && inside !== "(") add(token);
        break;
      }
      case "url":
        add(token, importing && open.length === 0 ? "style" : undefined);
        break;
      case "function":
        open.push(token.name);
        break;
      case "open":
        if (token.bracket === "{") {
          braces += 1;
          if (fontFaceNext) fontFace = braces;
          fontFaceNext = false;
          importing = false;
        } else {
          open.push(token.bracket);
        }
        break;
      case "close":
        if (token.bracket === "}") {
          if (braces === fontFace) fontFace = -1;
          braces = Math.max(0, braces - 1);
          open.length = 0;
        } else {
          open.pop();
        }
        break;
      case "end":
        importing = false;
        open.length = 0;
        break;
    }
  }
  return found;
}

/** The outside files `css` loads, each once ({@link placedInCss}). */
export const cssResources = (css: string): ExternalResource[] => eachAddress(placedInCss(css));

/** What ends a line in a script, which a `\` in a `"…"` or `'…'` string doesn't carry it over. */
const isLineEnd = (code: number) =>
  code === 10 || code === 13 || code === 0x2028 || code === 0x2029;

/**
 * Where the string or template literal that each quote of `script` would open ends: the place of its
 * closing quote, or -1 where it has none. A `"…"` or `'…'` string ends with its line, so an
 * apostrophe in a comment or a regular expression opens none. Read once from the end back, each
 * place going by the ones after it (#3232): looked for from each quote on, a script of nothing but
 * `\"` took the square of its length.
 */
function literalEnds(script: string): Int32Array {
  const ends = new Int32Array(script.length).fill(-1);
  /** Each quote's next end from the place being read, and from the one after it. */
  const next = { '"': -1, "'": -1, "`": -1 };
  const afterNext = { ...next };
  const quotes = ['"', "'", "`"] as const;
  for (let at = script.length - 1; at >= 0; at--) {
    const character = script.charAt(at);
    for (const quote of quotes) {
      const from = next[quote];
      if (character === quote) {
        ends[at] = from;
        next[quote] = at;
      } else if (character === "\\") {
        // The character after it is taken with it, whatever it is but a line's end.
        next[quote] = quote !== "`" && isLineEnd(script.charCodeAt(at + 1)) ? -1 : afterNext[quote];
      } else if (character === "\n" && quote !== "`") {
        next[quote] = -1;
      }
      afterNext[quote] = from;
    }
  }
  return ends;
}

/**
 * Each other website `script` uses, as far as it can be read without running it: every address in
 * its strings, a script, a stylesheet, a font, an image or a sound or video by its name, and
 * anything else as `other`. A script may send to an address as well as load from it (`fetch`,
 * `sendBeacon`), and the site then depends on that website too, or gives it its visitors' data
 * (#649, S1), so an address with no file name counts as well.
 */
function placedInScript(script: string): PlacedResource[] {
  const found: PlacedResource[] = [];
  const ends = literalEnds(script);
  for (let at = 0; at < script.length; at++) {
    const end = ends[at] ?? -1;
    if (end === -1) continue;
    const text = script.slice(at + 1, end);
    found.push(...placed(text, at + 1, kindByExtension(text.trim()) ?? "other"));
    at = end;
  }
  return found;
}

/** The other websites `script` uses, each address once ({@link placedInScript}). */
export const scriptResources = (script: string): ExternalResource[] =>
  eachAddress(placedInScript(script));

/** HTML without its comments, and where a place in it was before they were taken out. */
type Uncommented = { readonly text: string; readonly before: (at: number) => number };

/** `html` without its comments. One that never closes is left in. */
function withoutComments(html: string): Uncommented {
  let text = "";
  /** Where each comment was in `text`, and how long it and those before it were. */
  const cuts: { readonly at: number; readonly length: number }[] = [];
  let from = 0;
  let length = 0;
  for (;;) {
    const start = html.indexOf("<!--", from);
    const end = start === -1 ? -1 : html.indexOf("-->", start + 4);
    if (end === -1) break;
    text += html.slice(from, start);
    from = end + 3;
    length += from - start;
    cuts.push({ at: text.length, length });
  }
  text += html.slice(from);
  return {
    text,
    before: (at) => at + (cuts.findLast((cut) => cut.at <= at)?.length ?? 0),
  };
}

/** A start tag's `<` and name. */
const TAG_NAME = /<([a-z][a-z0-9-]*)\b/iy;

/** A start tag: its name, lower-case, and its attributes' text and where that is. */
type StartTag = { readonly name: string; readonly attributes: string; readonly at: number };

/**
 * Where a start tag open at each place of `html`, outside its quotes, ends: the place of its `>`, or
 * -1 where it has none. A quoted value is taken whole, so a `>` in it (`alt="Price > £5"`) doesn't
 * end the tag. Read once from the end back, as {@link literalEnds} is (#3232).
 */
function tagEnds(html: string): Int32Array {
  const ends = new Int32Array(html.length + 1).fill(-1);
  /** The next of each quote. */
  let double = -1;
  let single = -1;
  for (let at = html.length - 1; at >= 0; at--) {
    const character = html.charAt(at);
    let end = ends[at + 1] ?? -1;
    if (character === ">") {
      end = at;
    } else if (character === '"') {
      end = double === -1 ? -1 : (ends[double + 1] ?? -1);
      double = at;
    } else if (character === "'") {
      end = single === -1 ? -1 : (ends[single + 1] ?? -1);
      single = at;
    }
    ends[at] = end;
  }
  return ends;
}

/** The start tags of `html`. */
function startTags(html: string): StartTag[] {
  const tags: StartTag[] = [];
  let at = html.indexOf("<");
  if (at === -1) return tags;
  const ends = tagEnds(html);
  while (at !== -1) {
    TAG_NAME.lastIndex = at;
    const match = TAG_NAME.exec(html);
    const from = at + (match?.[0].length ?? 0);
    const end = match === null ? -1 : (ends[from] ?? -1);
    if (match !== null && end !== -1) {
      const name = (match[1] ?? "").toLowerCase();
      tags.push({ name, attributes: html.slice(from, end), at: from });
      at = end;
    }
    at = html.indexOf("<", at + 1);
  }
  return tags;
}

/** One attribute: its name, and its value however it is quoted. */
const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** What starts and ends an element whose contents are another language's. */
const STYLE_ELEMENT = { start: /<style\b/gi, end: /<\/style>/gi };
const SCRIPT_ELEMENT = { start: /<script\b/gi, end: /<\/script>/gi };

/**
 * The contents of each of `html`'s `<style>` or `<script>` elements, and where they are. One that
 * never closes has none, and nor then has any after it, so the rest isn't read again for each (#3232).
 */
function contentsOf(html: string, element: typeof STYLE_ELEMENT) {
  const contents: { readonly text: string; readonly at: number }[] = [];
  const next = (pattern: RegExp, from: number) => {
    pattern.lastIndex = from;
    return pattern.exec(html);
  };
  let from = 0;
  for (;;) {
    const start = next(element.start, from);
    const open = start === null ? -1 : html.indexOf(">", start.index + start[0].length);
    const end = open === -1 ? null : next(element.end, open + 1);
    if (end === null) return contents;
    contents.push({ text: html.slice(open + 1, end.index), at: open + 1 });
    from = end.index + end[0].length;
  }
}

/** An attribute's value, and where it is in the tag's attributes. */
type AttributeValue = { readonly value: string; readonly at: number };

/** The attributes of a start tag, by lower-case name. */
function attributesOf(text: string): Map<string, AttributeValue> {
  const attributes = new Map<string, AttributeValue>();
  for (const match of text.matchAll(ATTRIBUTE)) {
    const name = (match[1] ?? "").toLowerCase();
    if (attributes.has(name)) continue;
    const quoted = match[2] ?? match[3];
    const value = quoted ?? match[4] ?? "";
    // The value is the match's end, but for its closing quote.
    const end = match.index + match[0].length - (quoted === undefined ? 0 : 1);
    attributes.set(name, { value, at: end - value.length });
  }
  return attributes;
}

/** The addresses of a `srcset`, and where each is: the first word of each of its candidates. */
function srcsetUrls(srcset: string): AttributeValue[] {
  let next = 0;
  return srcset.split(",").map((candidate) => {
    const at = next + candidate.length - candidate.trimStart().length;
    next += candidate.length + 1;
    return { value: candidate.trim().split(/\s+/, 1)[0] ?? "", at };
  });
}

/** What a `<link>` loads, by its `rel` (and its `as`, for a preload). */
function linkKind(attributes: ReadonlyMap<string, AttributeValue>): ExternalKind | undefined {
  const rel = (attributes.get("rel")?.value ?? "").toLowerCase().split(/\s+/);
  if (rel.includes("stylesheet")) return "style";
  if (rel.some((token) => token === "icon" || token === "apple-touch-icon")) return "image";
  if (rel.includes("modulepreload")) return "script";
  if (rel.includes("preload") || rel.includes("prefetch")) {
    const as = (attributes.get("as")?.value ?? "").toLowerCase();
    if (as === "script" || as === "style" || as === "font" || as === "image") return as;
    return "other";
  }
  if (rel.includes("manifest")) return "other";
  return undefined;
}

/** Each address a start tag loads, what it is, and where it is in the tag's attributes. */
function placedInTag(
  name: string,
  attributes: ReadonlyMap<string, AttributeValue>,
): PlacedResource[] {
  const found: PlacedResource[] = [];
  const add = (address: AttributeValue | undefined, kind: ExternalKind) => {
    if (address !== undefined) found.push(...placed(address.value, address.at, kind));
  };
  const addSrcset = () => {
    const srcset = attributes.get("srcset");
    if (srcset === undefined) return;
    for (const { value, at } of srcsetUrls(srcset.value)) {
      add({ value, at: srcset.at + at }, "image");
    }
  };
  const src = attributes.get("src");
  switch (name) {
    case "script":
      add(src, "script");
      break;
    case "link": {
      const kind = linkKind(attributes);
      if (kind !== undefined) add(attributes.get("href"), kind);
      break;
    }
    case "img":
    case "input":
      add(src, "image");
      addSrcset();
      break;
    case "source":
      add(src, "media");
      addSrcset();
      break;
    case "video":
    case "audio":
    case "track":
    case "embed":
      add(src, "media");
      add(attributes.get("poster"), "image");
      break;
    case "object":
      add(attributes.get("data"), "media");
      break;
    case "iframe":
    case "frame":
      add(src, "frame");
      break;
  }
  const style = attributes.get("style");
  if (style !== undefined) found.push(...moved(placedInCss(style.value), style.at));
  return found;
}

/** Each address a start tag loads, and what it is, by its `name` and `attributes`, both lower-case. */
export const tagResources = (
  name: string,
  attributes: ReadonlyMap<string, string>,
): ExternalResource[] =>
  placedInTag(
    name,
    new Map([...attributes].map(([attribute, value]) => [attribute, { value, at: 0 }])),
  ).map(({ url, kind }) => ({ url, kind }));

/**
 * Each outside file `html` loads, where it's written (C8): scripts, stylesheets, images, sounds and videos, frames, the
 * fonts and images its styles name, and what its scripts load.
 */
function placedInHtml(html: string): PlacedResource[] {
  const { text, before } = withoutComments(html);
  const found = startTags(text).flatMap(({ name, attributes, at }) =>
    moved(placedInTag(name, attributesOf(attributes)), at),
  );
  for (const style of contentsOf(text, STYLE_ELEMENT)) {
    found.push(...moved(placedInCss(style.text), style.at));
  }
  for (const script of contentsOf(text, SCRIPT_ELEMENT)) {
    found.push(...moved(placedInScript(script.text), script.at));
  }
  return found.map((each) => ({
    ...each,
    from: before(each.from),
    to: before(each.to - 1) + 1,
  }));
}

/** The outside files `html` loads, each once ({@link placedInHtml}). */
export const htmlResources = (html: string): ExternalResource[] => eachAddress(placedInHtml(html));

/** `url` with its scheme: an address that starts `//` is taken as `https://`. */
const withScheme = (url: string) => (url.startsWith("//") ? `https:${url}` : url);

/**
 * Whether Settings allow `url` (C8): it is one of `allowed`, or under one of them that ends with
 * `/` (`https://cdn.example.com/lib/` allows everything in that folder). An address that starts
 * `//` matches its `https://` form.
 */
export function isAllowed(url: string, allowed: readonly string[]): boolean {
  const address = withScheme(url.trim());
  return allowed.some((entry) => {
    const trimmed = entry.trim();
    return trimmed === address || (trimmed.endsWith("/") && address.startsWith(trimmed));
  });
}

/** The languages a site's own code is written in. */
export type CodeLanguage = "html" | "css" | "javascript";

const PLACED_IN = {
  html: placedInHtml,
  css: placedInCss,
  javascript: placedInScript,
} satisfies Record<CodeLanguage, (code: string) => PlacedResource[]>;

/** The addresses of other websites a site's own code may load files from. */
export type AllowedFiles = {
  /** Those Settings allow, once the owner has confirmed them (#649). */
  readonly allowed: readonly string[];
  /** Those the site keeps a copy of (Download and bundle). */
  readonly kept: readonly string[];
};

/** What `site` allows: nothing Settings list until the owner has confirmed them, as they came with it. */
export const allowedFilesOf = (site: SiteDoc, allowListConfirmed: boolean): AllowedFiles => ({
  allowed: allowListConfirmed ? site.settings.allowedExternalUrls : [],
  kept: (site.code.bundled ?? []).map((file) => file.url),
});

/**
 * The files from other websites in `code` that stop an export, each place one is written: what Site
 * Check reports and what the code editor marks, so the two can't disagree (#1223). One the site keeps
 * a copy of is fine in HTML and CSS, which the export points at the copy; a script's addresses it
 * can't rewrite.
 */
export function refusedFiles(
  code: string,
  language: CodeLanguage,
  { allowed, kept }: AllowedFiles,
): PlacedResource[] {
  const fine = language === "javascript" ? allowed : [...allowed, ...kept];
  return PLACED_IN[language](code).filter(({ url }) => !isAllowed(url, fine));
}
