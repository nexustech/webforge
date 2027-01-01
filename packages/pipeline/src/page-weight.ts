// What a phone downloads for each page of a built site (SEO-13, #2286), worked out from its files:
// nothing is requested, timed or drawn. Only the export worker loads this, never main (#892).
import { posix } from "node:path";
import { gzipSync } from "node:zlib";
import type { MediaItem, PagePart, PageWeight, SiteWeights, Theme } from "@webforge/model";
import { Parser } from "htmlparser2";
import type { BuildWarning } from "./export-context.js";
import { imageNameOf } from "./images.js";
import { chosenFrom, matchesMedia, type Screen } from "./picture-choice.js";
import { isSiteStylesheet } from "./preview-stylesheet.js";
import { isLeftOutWarning } from "./site-build/left-out-codes.js";
import type { BuiltSite } from "./site-build/types.js";

/** Lighthouse's phone, which the limits' sources measure with: a Moto G Power. */
const PHONE: Screen = { width: 412, height: 823, density: 1.75 };

/** The elements browsers draw in italics by themselves. */
const ITALIC = new Set(["address", "cite", "dfn", "em", "i", "var"]);

/** The theme's fonts, by the class that sets each: `font-sans` is its body font. */
const FONT_CLASSES = ["heading", "sans", "accent"] as const;
type FontClass = (typeof FONT_CLASSES)[number];

/** A class a phone has: its `max-…:` variants if any, its name, and whether it's marked to win. */
const ON_A_PHONE = /^((?:max-[a-z]+:)*)(!?)([a-z-]+)(!?)$/;
/** A class that numbers an item by itself: a counter before its text, or a list's marker in a font. */
const NUMBERED = /counter\(|^marker:font-([a-z]+)$/;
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

/** The characters a page shows in one of the theme's fonts. */
type Letters = { readonly upright: Set<number>; readonly italic: Set<number> };

/** A file a page loads: `later` once a visitor scrolls to it. */
type Loaded = { readonly file: string; readonly later: boolean };

/** What a page's HTML asks for. */
type PageRead = {
  readonly stylesheets: readonly string[];
  /** What its own `<style>`s hold. */
  readonly css: string;
  readonly scripts: readonly string[];
  /** Those of its scripts that hold up its first view: in its head, and not put off. */
  readonly blocking: readonly string[];
  /** Pictures, and films and sounds that play by themselves. */
  readonly media: readonly Loaded[];
  /** The file of its first picture, as `Picture` marks it. */
  readonly first: string | undefined;
  readonly letters: Readonly<Record<FontClass, Letters>>;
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

const FONT_FACE = /@font-face\s*\{([^}]*)\}/gi;

/** The font files `css`, in the folder `from`, offers: of each face, the first the site has. */
function fontFacesIn(files: BuiltSite["files"], css: string, from: string): readonly FontFace[] {
  return [...css.matchAll(FONT_FACE)].flatMap(([, block = ""]) => {
    const value = (name: string) =>
      new RegExp(String.raw`(?:^|[;\s])${name}\s*:\s*([^;]+)`, "i").exec(block)?.[1]?.trim();
    const url = urlsIn(block).find((each) => fileAt(files, each, from) !== undefined);
    const file = fileAt(files, url, from);
    if (file === undefined) return [];
    return [
      {
        family: (value("font-family") ?? "").replaceAll(/["']/g, ""),
        italic: /^(?:italic|oblique)/i.test(value("font-style") ?? ""),
        file,
        ranges: rangesOf(value("unicode-range")),
      },
    ];
  });
}

/** Whether a page that shows `characters` needs the font file `face`. */
const needs = ({ ranges }: FontFace, characters: ReadonlySet<number>) =>
  [...characters].some((code) => ranges.some(([first, last]) => code >= first && code <= last));

/**
 * What `classes` say of an element on a phone: the last marked to win, else the last for narrow
 * screens only, which the stylesheet has after the rest, else the last.
 */
function saidBy<Said>(classes: readonly string[], of: (name: string) => Said | undefined) {
  const said = classes.flatMap((each) => {
    const [, narrow, before, name = "", after] = ON_A_PHONE.exec(each) ?? [];
    const is = of(name);
    if (is === undefined) return [];
    return [{ is, wins: before === "!" || after === "!", narrow: narrow !== "" }];
  });
  return (said.findLast(({ wins }) => wins) ?? said.findLast((each) => each.narrow) ?? said.at(-1))
    ?.is;
}

const fontOf = (name: string) => FONT_CLASSES.find((each) => name === `font-${each}`);
const slantOf = (name: string) =>
  name === "italic" ? true : name === "not-italic" ? false : undefined;

/** The classes that show an element, one of which undoes `hidden`. */
const SHOWN = /^(?:(?:inline-)?(?:block|flex|grid|table)|inline|contents|flow-root|list-item)$/;
const hiddenBy = (name: string) =>
  name === "hidden" ? true : SHOWN.test(name) ? false : undefined;

/** Reads what page `path`'s HTML asks for, on a {@link PHONE}. */
function readPage(files: BuiltSite["files"], path: string, html: string): PageRead {
  const from = posix.dirname(path);
  const stylesheets: string[] = [];
  const scripts: string[] = [];
  const media: Loaded[] = [];
  const blocking: string[] = [];
  let css = "";
  const none = (): Letters => ({ upright: new Set(), italic: new Set() });
  const letters: Record<FontClass, Letters> = { heading: none(), sans: none(), accent: none() };
  let first: PageRead["first"];
  /** Whether the `<video>` or `<audio>` open now plays by itself and has no file yet. */
  let playing = false;
  /** The elements open now, outermost first, and the font each's text is in. */
  const open: {
    readonly name: string;
    readonly font: FontClass;
    readonly italic: boolean;
    readonly hidden: boolean;
  }[] = [];
  const within = (test: (name: string) => boolean) => open.some(({ name }) => test(name));
  /** What the `<picture>` open now offers: its first source this phone can show. */
  let source: { readonly srcset: string; readonly sizes: string | undefined } | undefined;
  const add = (url: string | undefined, later = false) => {
    const file = fileAt(files, url, from);
    if (file !== undefined) media.push({ file, later });
    return file;
  };
  const show = (text: string, as?: FontClass) => {
    const { font = "sans", italic = false } = open.at(-1) ?? {};
    const shown = letters[as ?? font][italic ? "italic" : "upright"];
    for (const character of text) {
      const code = character.codePointAt(0);
      if (code !== undefined) shown.add(code);
    }
  };
  const readPicture = (attributes: Readonly<Record<string, string>>) => {
    const { src, srcset, sizes } = attributes;
    const offered = source ?? (srcset === undefined ? undefined : { srcset, sizes });
    const url = offered === undefined ? src : chosenFrom(offered.srcset, offered.sizes, PHONE);
    const later = attributes.loading === "lazy";
    // One that waits to be scrolled to never is while it's hidden; any other loads all the same.
    if (later && open.at(-1)?.hidden === true) return;
    const file = add(url ?? src, later);
    if (attributes.fetchpriority === "high") first ??= file;
  };
  // Attribute names come lower-case, however React wrote them (`srcSet`, `fetchPriority`).
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const classes = attributes.class?.split(/\s+/) ?? [];
        const around = open.at(-1);
        open.push({
          name,
          font: saidBy(classes, fontOf) ?? around?.font ?? "sans",
          italic: saidBy(classes, slantOf) ?? (ITALIC.has(name) || around?.italic === true),
          hidden:
            around?.hidden === true ||
            attributes.hidden !== undefined ||
            saidBy(classes, hiddenBy) === true,
        });
        if (within((each) => each === "template" || each === "noscript")) return;
        for (const each of classes) {
          const numbered = NUMBERED.exec(each);
          if (numbered !== null) show("0123456789", fontOf(`font-${numbered[1]}`));
        }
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
            if (file === undefined) break;
            scripts.push(file);
            const { async, defer, type } = attributes;
            const putOff = async !== undefined || defer !== undefined || type === "module";
            if (!putOff && within((each) => each === "head")) blocking.push(file);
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
        if (within((name) => name === "style")) css += text;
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
  return { stylesheets, css, scripts, blocking, media, first, letters };
}

/** The heaviest of `parts`. */
const heaviest = (parts: readonly [PagePart, ...PagePart[]]): PagePart =>
  parts.reduce((most, part) => (part.bytes > most.bytes ? part : most));

const sumOf = (parts: readonly { readonly bytes: number }[]) =>
  parts.reduce((sum, { bytes }) => sum + bytes, 0);

/**
 * What a {@link PHONE} downloads for each page of `built`, the site made from `site`: its HTML,
 * stylesheets and scripts as a web host sends them, gzipped; each font file with a character the page
 * shows in that font, upright or in italics as the text is; and of each picture the one file the phone
 * picks. A file is counted once a page, and "later" only when nothing above loads it. What comes from
 * another website isn't counted. A font with a file for each weight counts them all, and a font kept
 * for the person's own code is taken to be in any of the page's text, as their CSS isn't followed.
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

  /** What a stylesheet offers and loads: fonts, the theme's or the person's own, and other files. */
  type Styles = {
    readonly faces: readonly FontFace[];
    readonly kept: readonly FontFace[];
    readonly loads: readonly string[];
  };
  const keptIn = (css: string, from: string): Styles => ({
    faces: [],
    kept: fontFacesIn(files, css, from),
    loads: urlsIn(css.replaceAll(FONT_FACE, "")).flatMap((url) => fileAt(files, url, from) ?? []),
  });
  const styles = new Map<string, Styles>();
  const readStyles = (file: string) => {
    const known = styles.get(file);
    if (known !== undefined) return known;
    const css = decoder.decode(files.get(file));
    const from = posix.dirname(file);
    const read = isSiteStylesheet(file)
      ? { faces: fontFacesIn(files, css, from), kept: [], loads: [] }
      : keptIn(css, from);
    styles.set(file, read);
    return read;
  };

  const mediaIds = new Map(site.media.map(({ id, name }) => [name, id]));
  const mediaPart = (file: string): PagePart => {
    const mediaId = mediaIds.get(imageNameOf(file) ?? "");
    const bytes = sentBytes(file);
    return mediaId === undefined ? { kind: "other", bytes } : { kind: "picture", bytes, mediaId };
  };
  const { heading, body, accent } = site.theme.fonts;
  const families = { heading: heading.family, sans: body.family, accent: accent.family };

  const pages = [...files].flatMap(([path, data]): PageWeight[] => {
    if (!path.endsWith(".html")) return [];
    const page = readPage(files, path, decoder.decode(data));
    // An old address's page only sends visitors on (5.15): it has no stylesheet.
    if (page.stylesheets.length === 0) return [];
    const pagePath = path.slice(0, -".html".length);
    const sheets = [...new Set(page.stylesheets)];
    const read = [...sheets.map(readStyles), keptIn(page.css, posix.dirname(path))];

    const faces = read.flatMap((each) => each.faces);
    /** Those of `offered` the page needs, each for the text in the fonts `fontsOf` has for it. */
    const usedOf = (
      offered: readonly FontFace[],
      fontsOf: (face: FontFace) => readonly FontClass[],
    ) =>
      offered.filter((face) => {
        const lettersIn = (slant: keyof Letters) =>
          new Set(fontsOf(face).flatMap((each) => [...page.letters[each][slant]]));
        if (needs(face, lettersIn(face.italic ? "italic" : "upright"))) return true;
        // A font with no italics of its own has its upright ones slanted by the browser.
        const slanted =
          !face.italic && !offered.some((each) => each.italic && each.family === face.family);
        return slanted && needs(face, lettersIn("italic"));
      });
    const used = usedOf(faces, (face) =>
      FONT_CLASSES.filter((each) => families[each] === face.family),
    );
    const kept = usedOf(
      read.flatMap((each) => each.kept),
      () => FONT_CLASSES,
    );
    const fontBytes = new Map<string, number>();
    for (const { family, file } of used) {
      fontBytes.set(family, (fontBytes.get(family) ?? 0) + sentBytes(file));
    }
    const fonts = [...fontBytes]
      .map(([family, bytes]) => ({ family, bytes }))
      .sort((a, b) => b.bytes - a.bytes);

    const atOnce = new Set([
      ...page.media.flatMap(({ file, later }) => (later ? [] : [file])),
      ...read.flatMap((each) => each.loads),
      ...kept.map(({ file }) => file),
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
      { kind: "scripts", bytes: sumFiles(new Set(page.blocking)) },
      { kind: "fonts", bytes: upright },
      ...(first === undefined ? [] : [mediaPart(first)]),
    ];
    return [
      {
        path: pagePath,
        title: built.titles.get(pagePath) ?? "",
        total: sumOf(all),
        later: sumFiles(later),
        largest: heaviest(all),
        firstView: { bytes: sumOf(early), largest: heaviest(early) },
        fonts,
      },
    ];
  });

  const isUntrusted = ({ code }: BuildWarning) => code === "item-untrusted";
  const leftOut = built.report.warnings.filter(isLeftOutWarning);
  return {
    pages,
    leftOut: {
      untrusted: leftOut.some(isUntrusted),
      other: leftOut.some((warning) => !isUntrusted(warning)),
    },
  };
}
