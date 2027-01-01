// What a phone downloads for each page of a built site (SEO-13, #2286), worked out from its files:
// nothing is requested, timed or drawn. Only the export worker loads this, never main (#892).
import { posix } from "node:path";
import { gzipSync } from "node:zlib";
import type { MediaItem, PagePart, PageWeight, SiteWeights, Theme } from "@webforge/model";
import { Parser } from "htmlparser2";
import { chosenFrom, matchesMedia, type Screen } from "./picture-choice.js";
import { isLeftOutWarning } from "./site-build/left-out-codes.js";
import type { BuiltSite } from "./site-build/types.js";

/** Lighthouse's phone, which the limits' sources measure with: a Moto G Power. */
export const PHONE: Screen = { width: 412, height: 823, density: 1.75 };

/** The elements browsers draw in italics by themselves. */
const ITALIC = new Set(["address", "cite", "dfn", "em", "i", "var"]);
const HEADING = /^h[1-6]$/;
/** Elements whose text isn't drawn, or whose content a page with scripts doesn't load. */
const UNSEEN = new Set(["head", "noscript", "script", "style", "template"]);
/** Files a web host sends gzipped; pictures, fonts and films are packed already. */
const TEXT_FILE = /\.(?:css|html|js|json|svg|txt|xml)$/;
/** The picture formats every browser of today's phones shows, for a `<source>` that names one. */
const PICTURE_TYPES = /^image\/(?:avif|gif|jpeg|png|svg\+xml|webp)$/i;

/** A font file the site's stylesheet offers, and the characters a page needs it for. */
type FontFace = {
  readonly family: string;
  readonly italic: boolean;
  readonly file: string;
  readonly ranges: readonly (readonly [number, number])[];
};

/** A file a page loads: `later` once a visitor scrolls to it. */
type Loaded = { readonly file: string; readonly later: boolean };

/** What a page's HTML asks for. */
type PageRead = {
  readonly stylesheets: readonly string[];
  readonly scripts: readonly string[];
  /** Pictures, and films and sounds that play by themselves. */
  readonly media: readonly Loaded[];
  /** The file of its first picture, as `Picture` marks it. */
  readonly first: string | undefined;
  /** The characters it shows: upright ones, and those in italics, in headings and elsewhere. */
  readonly upright: ReadonlySet<number>;
  readonly italicHeading: ReadonlySet<number>;
  readonly italicText: ReadonlySet<number>;
};

/** The addresses `css` has in `url(…)`, but those that hold their own data. */
const urlsIn = (css: string): readonly string[] =>
  [...css.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gis)].flatMap(([, , url = ""]) =>
    url === "" || /^(?:data:|#)/i.test(url) ? [] : [url],
  );

/**
 * The file among `files` that `url` is, in a file in the folder `from`; `undefined` for an address on
 * another website, which isn't counted, or a file the site lacks. The "Page not found" page's start
 * at the site's root (`/assets/…`).
 */
function fileAt(
  files: BuiltSite["files"],
  url: string | undefined,
  from: string,
): string | undefined {
  const [path = ""] = url?.trim().split(/[?#]/) ?? [];
  const file = path.startsWith("/") ? path.slice(1) : posix.join(from, path);
  return files.has(file) ? file : undefined;
}

/** The `unicode-range` `text` as code points, first and last: every character without one. */
function rangesOf(text: string | undefined): FontFace["ranges"] {
  if (text === undefined) return [[0, 0x10ffff]];
  return [...text.matchAll(/U\+([\da-f?]+)(?:-([\da-f]+))?/gi)].map(([, first = "", last]) => [
    Number.parseInt(first.replaceAll("?", "0"), 16),
    Number.parseInt(last ?? first.replaceAll("?", "f"), 16),
  ]);
}

/** The font files `css`, the site's own stylesheet in `from`, offers. */
function fontFacesIn(files: BuiltSite["files"], css: string, from: string): readonly FontFace[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].flatMap(([, block = ""]) => {
    const value = (name: string) =>
      new RegExp(String.raw`(?:^|[;\s])${name}\s*:\s*([^;]+)`).exec(block)?.[1]?.trim();
    const [url] = urlsIn(block);
    const file = fileAt(files, url, from);
    if (file === undefined) return [];
    return [
      {
        family: (value("font-family") ?? "").replaceAll(/["']/g, ""),
        italic: value("font-style") === "italic",
        file,
        ranges: rangesOf(value("unicode-range")),
      },
    ];
  });
}

/** Whether a page that shows `characters` needs the font file `face`. */
const needs = ({ ranges }: FontFace, characters: ReadonlySet<number>) =>
  [...characters].some((code) => ranges.some(([first, last]) => code >= first && code <= last));

/** Reads what page `path`'s HTML asks for, on a {@link PHONE}. */
function readPage(files: BuiltSite["files"], path: string, html: string): PageRead {
  const from = posix.dirname(path);
  const stylesheets: string[] = [];
  const scripts: string[] = [];
  const media: Loaded[] = [];
  const upright = new Set<number>();
  const italicHeading = new Set<number>();
  const italicText = new Set<number>();
  let first: PageRead["first"];
  /** Whether the `<video>` or `<audio>` open now plays by itself and has no file yet. */
  let playing = false;
  /** The elements open now, outermost first. */
  const open: string[] = [];
  const within = (test: (name: string) => boolean) => open.some(test);
  /** What the `<picture>` open now offers: its first source this phone can show. */
  let source: { readonly srcset: string; readonly sizes: string | undefined } | undefined;
  const add = (url: string | undefined, later = false) => {
    const file = fileAt(files, url, from);
    if (file !== undefined) media.push({ file, later });
    return file;
  };
  const show = (text: string) => {
    const heading = within((name) => HEADING.test(name));
    const italic = within((name) => ITALIC.has(name));
    for (const character of text) {
      const code = character.codePointAt(0);
      if (code === undefined) continue;
      (italic ? (heading ? italicHeading : italicText) : upright).add(code);
    }
  };
  const readPicture = (attributes: Readonly<Record<string, string>>) => {
    const { src, srcset, sizes } = attributes;
    const offered = source ?? (srcset === undefined ? undefined : { srcset, sizes });
    const url = offered === undefined ? src : chosenFrom(offered.srcset, offered.sizes, PHONE);
    const file = add(url ?? src, attributes.loading === "lazy");
    if (attributes.fetchpriority === "high") first ??= file;
  };
  // Attribute names come lower-case, however React wrote them (`srcSet`, `fetchPriority`).
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        open.push(name);
        if (within((each) => each === "template" || each === "noscript")) return;
        if (attributes.style !== undefined) for (const url of urlsIn(attributes.style)) add(url);
        switch (name) {
          case "link": {
            if (attributes.rel !== "stylesheet") break;
            const file = fileAt(files, attributes.href, from);
            if (file !== undefined) stylesheets.push(file);
            break;
          }
          case "script": {
            const file = fileAt(files, attributes.src, from);
            if (file !== undefined) scripts.push(file);
            break;
          }
          case "picture":
            source = undefined;
            break;
          case "source": {
            const { srcset, sizes, type, media: query = "" } = attributes;
            const shows =
              (type === undefined || PICTURE_TYPES.test(type)) && matchesMedia(query, PHONE);
            if (srcset !== undefined && shows) source ??= { srcset, sizes };
            // A film's or a sound's own first file, when that plays by itself.
            if (attributes.src !== undefined && playing) {
              add(attributes.src);
              playing = false;
            }
            break;
          }
          case "img":
            readPicture(attributes);
            break;
          case "video":
          case "audio":
            add(attributes.poster);
            playing = attributes.autoplay !== undefined;
            if (playing && attributes.src !== undefined) {
              add(attributes.src);
              playing = false;
            }
            break;
          case "input":
          case "textarea":
            show(`${attributes.placeholder ?? ""}${attributes.value ?? ""}`);
            break;
        }
      },
      ontext(text) {
        if (within((name) => name === "style")) for (const url of urlsIn(text)) add(url);
        if (!within((name) => UNSEEN.has(name))) show(text);
      },
      onclosetag(name) {
        if (name === "picture") source = undefined;
        if (name === "video" || name === "audio") playing = false;
        open.pop();
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return { stylesheets, scripts, media, first, upright, italicHeading, italicText };
}

/** The heaviest of `parts`. */
const heaviest = (parts: readonly [PagePart, ...PagePart[]]): PagePart =>
  parts.reduce((most, part) => (part.bytes > most.bytes ? part : most));

const sumOf = (parts: readonly { readonly bytes: number }[]) =>
  parts.reduce((sum, { bytes }) => sum + bytes, 0);

/**
 * What a {@link PHONE} downloads for each page of `built`, the site made from `site`: its HTML,
 * stylesheets and scripts as a web host sends them, gzipped; each font file with a character the page
 * shows, upright or in italics as the text is; and of each picture the one file the phone picks.
 * A file is counted once a page, and "later" only when nothing above loads it. What comes from
 * another website isn't counted.
 */
export function siteWeights(
  built: BuiltSite,
  site: { readonly media: readonly Pick<MediaItem, "id" | "name">[]; readonly theme: Theme },
): SiteWeights {
  const { files } = built;
  const decoder = new TextDecoder();
  const sizes = new Map<string, number>();
  /** What the host sends for `file`, in bytes. */
  const sentBytes = (file: string): number => {
    const known = sizes.get(file);
    if (known !== undefined) return known;
    const data = files.get(file) ?? new Uint8Array();
    const bytes = TEXT_FILE.test(file) ? gzipSync(data).byteLength : data.byteLength;
    sizes.set(file, bytes);
    return bytes;
  };
  const sumFiles = (each: Iterable<string>) =>
    [...each].reduce((sum, file) => sum + sentBytes(file), 0);

  /** What each stylesheet offers and loads: the site's fonts, and what the person's own names. */
  const styles = new Map<string, { faces: readonly FontFace[]; loads: readonly string[] }>();
  const readStyles = (file: string) => {
    const known = styles.get(file);
    if (known !== undefined) return known;
    const css = decoder.decode(files.get(file));
    const from = posix.dirname(file);
    const own = posix.basename(file).startsWith("site.");
    const read = {
      faces: own ? fontFacesIn(files, css, from) : [],
      loads: own ? [] : urlsIn(css).flatMap((url) => fileAt(files, url, from) ?? []),
    };
    styles.set(file, read);
    return read;
  };

  const mediaIds = new Map(site.media.map(({ id, name }) => [name, id]));
  /** The Media id of the picture `file` is a size of (`assets/img/cakes-640.webp`). */
  const mediaIdOf = (file: string) =>
    mediaIds.get(/^assets\/img\/(.+)-\d+\.\w+$/.exec(file)?.[1] ?? "");
  const mediaPart = (file: string): PagePart => {
    const mediaId = mediaIdOf(file);
    const bytes = sentBytes(file);
    return mediaId === undefined ? { kind: "other", bytes } : { kind: "picture", bytes, mediaId };
  };
  const heading = site.theme.fonts.heading.family;
  const body = site.theme.fonts.body.family;

  const pages = [...files].flatMap(([path, data]): PageWeight[] => {
    if (!path.endsWith(".html")) return [];
    const page = readPage(files, path, decoder.decode(data));
    // An old address's page only sends visitors on (5.15): it has no stylesheet.
    if (page.stylesheets.length === 0) return [];
    const sheets = [...new Set(page.stylesheets)];
    const read = sheets.map(readStyles);

    const faces = read.flatMap((each) => each.faces);
    const used = faces.filter((face) => {
      if (!face.italic && needs(face, page.upright)) return true;
      // A font with no italics of its own has its upright ones slanted by the browser.
      if (!face.italic && faces.some((each) => each.italic && each.family === face.family)) {
        return false;
      }
      // Italics in the font of what they're in; the accent font can be on either.
      const accent = face.family !== heading && face.family !== body;
      return (
        ((accent || face.family === heading) && needs(face, page.italicHeading)) ||
        ((accent || face.family === body) && needs(face, page.italicText))
      );
    });
    const families = new Map<string, number>();
    for (const { family, file } of used) {
      families.set(family, (families.get(family) ?? 0) + sentBytes(file));
    }
    const fonts = [...families]
      .map(([family, bytes]) => ({ family, bytes }))
      .sort((a, b) => b.bytes - a.bytes);

    const atOnce = new Set([
      ...page.media.flatMap(({ file, later }) => (later ? [] : [file])),
      ...read.flatMap((each) => each.loads),
    ]);
    const later = new Set(page.media.flatMap(({ file }) => (atOnce.has(file) ? [] : [file])));
    const html: PagePart = { kind: "html", bytes: sentBytes(path) };
    const css: PagePart = { kind: "styles", bytes: sumFiles(sheets) };
    const all: readonly [PagePart, ...PagePart[]] = [
      html,
      css,
      { kind: "scripts", bytes: sumFiles(new Set(page.scripts)) },
      { kind: "fonts", bytes: sumOf(fonts) },
      ...[...atOnce, ...later].map(mediaPart),
    ];
    const { first } = page;
    // Text shows in the browser's own slant until an italic file comes, so those don't hold it up.
    const upright = sumFiles(used.flatMap(({ italic, file }) => (italic ? [] : [file])));
    const early: readonly [PagePart, ...PagePart[]] = [
      html,
      css,
      { kind: "fonts", bytes: upright },
      ...(first === undefined ? [] : [mediaPart(first)]),
    ];
    return [
      {
        path: path.slice(0, -".html".length),
        total: sumOf(all),
        later: sumFiles(later),
        largest: heaviest(all),
        firstView: { bytes: sumOf(early), largest: heaviest(early) },
        fonts,
      },
    ];
  });

  const leftOut = built.report.warnings.filter(isLeftOutWarning);
  const untrusted = leftOut.filter(({ code }) => code === "item-untrusted").length;
  return { pages, leftOut: { untrusted, other: leftOut.length - untrusted } };
}
