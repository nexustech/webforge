import type { z } from "zod";
import { COMPONENT_CONTRACT, type StoredComponent, storedComponentSchema } from "./components.js";
import type { NodeDoc } from "./documents.js";
import { isIdFormIssue, type MediaId, mediaIdSchema, pageIdSchema } from "./ids.js";
import { crc32 } from "./image-size.js";
import type { FileMeta, ImageMeta } from "./media.js";
import { type SiteSettings, siteSettingsSchema } from "./settings.js";
import { createSite, type SiteDoc } from "./site-doc.js";

// Builders for tests' sites (#1980), at @webforge/model/testing: one way to make a test site, its
// elements and its Media, where each package's tests had their own. Plain functions, no Vitest, so
// a story or an E2E helper can take them too. Only tests may import this entry
// (dependency-cruiser's `model-testing-only-in-tests`), so the app never carries it. Model's own
// tests import it as `./testing.js`; @webforge/test-utils can't hold it, as it depends on model.

/**
 * A new site, "Bakery" in English, whose home page holds `home`; `changes` replace parts of it
 * after it's made (its `layout`, `theme`, `settings`, `media`…).
 */
export function testSite(home: readonly NodeDoc[] = [], changes: Partial<SiteDoc> = {}): SiteDoc {
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
    homeDoc: { root: { props: {} }, content: [...home] },
  });
  return { ...site, ...changes };
}

/** `site`, a new one unless given, with `name` as its settings have it. */
export function siteNamed(name: string, site: SiteDoc = testSite()): SiteDoc {
  const { settings } = site;
  return { ...site, settings: { ...settings, general: { ...settings.general, name } } };
}

/** An element of `type` with the id `id` and `props`. */
export const testNode = (
  type: string,
  id: string,
  props: Readonly<Record<string, unknown>> = {},
): NodeDoc => ({ type, props: { id, ...props } });

/** A value of its own for a phone, a tablet or both, and `desktop` on the rest. */
export const perDevice = (desktop: string, mobile?: string, tablet?: string) => ({
  $responsive: { desktop, ...(tablet && { tablet }), ...(mobile && { mobile }) },
});

/** A made-up SHA-256 in hex, 64 of `char`: a stored file's hash, for a test. */
export const testHash = (char = "a"): string => char.repeat(64);

/** An image in Media, 1200 × 800, with its alt text; `changes` replace parts of it. */
export function testImage(id: string, changes: Partial<ImageMeta> = {}): ImageMeta {
  return {
    id: mediaIdSchema.parse(id),
    kind: "image",
    hash: testHash("a"),
    name: id,
    fileName: `${id}.jpg`,
    mimeType: "image/jpeg",
    width: 1200,
    height: 800,
    alt: "Loaves on the counter",
    ...changes,
  };
}

/** A PDF in Media of `size` bytes; `changes` replace parts of it. */
export function testFile(id: string, size: number, changes: Partial<FileMeta> = {}): FileMeta {
  return {
    id: mediaIdSchema.parse(id),
    kind: "file",
    hash: testHash("b"),
    name: id,
    fileName: `${id}.pdf`,
    mimeType: "application/pdf",
    size,
    ...changes,
  };
}

/** A zod schema's definition, as zod 4 keeps it: its kind, and what that kind has. */
type SchemaDef = { readonly type: string; readonly [key: string]: unknown };

/**
 * The paths in `schema` that hold a picture: every {@link mediaIdSchema}. It throws rather than
 * miss one: at a kind of schema it doesn't know, at an id it can't tell the kind of (a copy that
 * `.describe()` or `.meta()` made, say), and at a picture in a list, which
 * {@link settingsWithPictures} can't fill in yet.
 */
export function picturePathsIn(schema: z.core.$ZodType, path: readonly string[] = []): string[][] {
  if (schema === mediaIdSchema) return [[...path]];
  if (schema === pageIdSchema) return [];
  const at = path.join(".");
  const def = schema._zod.def as unknown as SchemaDef;
  const inside = (part: unknown, ...key: string[]) =>
    picturePathsIn(part as z.core.$ZodType, [...path, ...key]);
  const inList = (...parts: readonly unknown[]): string[][] => {
    if (parts.some((part) => inside(part).length > 0)) {
      throw new Error(`${at} holds pictures in a list or a choice: teach picturePathsIn about it`);
    }
    return [];
  };
  switch (def.type) {
    case "object":
      return Object.entries(def.shape as object).flatMap(([key, part]) => inside(part, key));
    case "optional":
    case "nullable":
      return inside(def.innerType);
    case "array":
      return inList(def.element);
    case "record":
      return inList(def.keyType, def.valueType);
    case "union":
      return inList(...(def.options as readonly unknown[]));
    case "string": {
      // Refused for an id's form, it is an id, of a kind not known here.
      const refused = (schema as z.ZodType).safeParse("-").error?.issues ?? [];
      if (refused.some((issue) => isIdFormIssue(issue as z.core.$ZodRawIssue))) {
        throw new Error(`${at} holds an id that is neither mediaIdSchema nor pageIdSchema`);
      }
      return [];
    }
    case "boolean":
    case "number":
    case "enum":
    case "literal":
      return [];
    default:
      throw new Error(`${at} is a ${def.type}: teach picturePathsIn about it`);
  }
}

/** `object` with `value` at `path`, making the objects on the way that aren't there. */
const withValueAt = (object: unknown, path: readonly string[], value: unknown): unknown => {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  const parts = (object ?? {}) as Readonly<Record<string, unknown>>;
  return { ...parts, [key]: withValueAt(parts[key], rest, value) };
};

/**
 * `settings` with a different picture in every field that can hold one (#2948), and those pictures
 * by path (`general.logo`). The fields come from {@link siteSettingsSchema} itself, so a test that
 * goes through them covers one added later.
 */
export function settingsWithPictures(settings: SiteSettings): {
  readonly settings: SiteSettings;
  readonly pictures: Readonly<Record<string, MediaId>>;
} {
  let filled: unknown = settings;
  const pictures: Record<string, MediaId> = {};
  for (const path of picturePathsIn(siteSettingsSchema)) {
    const mediaId = mediaIdSchema.parse(`picture-${path.join("-")}`);
    pictures[path.join(".")] = mediaId;
    filled = withValueAt(filled, path, mediaId);
  }
  return { settings: siteSettingsSchema.parse(filled), pictures };
}

/**
 * The start of a PNG claiming `width` × `height` pixels: its signature and IHDR chunk (8-bit
 * RGBA), then zeros to `length` bytes. Enough for its size to be read, not to be decoded; a test
 * that needs a broken header changes these bytes or writes its own, saying why (#2746).
 */
export function pngHeader(width: number, height: number, length = 33): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6], 24);
  return bytes;
}

/** The first bytes of a JPEG of `width` × `height`: a comment segment, then its frame header. */
export const jpegHeader = (width: number, height: number): Uint8Array => {
  const [tall, wide] = [
    [height >> 8, height & 0xff],
    [width >> 8, width & 0xff],
  ];
  const comment = [0xff, 0xfe, 0, 4, 0x68, 0x69];
  return new Uint8Array([
    ...[0xff, 0xd8],
    ...comment,
    ...[0xff, 0xc2, 0, 0x11, 8, ...tall, ...wide, 3, 0, 0, 0, 0],
  ]);
};

/** `bytes` with `inserted`, one after another, put in at `at`. */
function withInserted(bytes: Uint8Array, at: number, ...inserted: readonly Uint8Array[]) {
  const parts = [bytes.subarray(0, at), ...inserted, bytes.subarray(at)];
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of parts) {
    whole.set(part, to);
    to += part.length;
  }
  return whole;
}

/** How many bytes {@link withOrientation} puts in a JPEG, after its first two. */
export const EXIF_LENGTH = 36;

/**
 * `jpeg` saying it's shown at `orientation` (EXIF's 1 to 8), as a phone's photo does: an EXIF
 * segment with nothing else in it, put first. Its pixels stay as they are.
 */
export function withOrientation(
  jpeg: Uint8Array,
  orientation: number,
  littleEndian = false,
): Uint8Array {
  // The segment's marker and length, "Exif", then the EXIF itself.
  const segment = new Uint8Array(EXIF_LENGTH);
  segment.set([0xff, 0xe1, 0, EXIF_LENGTH - 2, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  segment.set(orientationExif(orientation, littleEndian), 10);
  return withInserted(jpeg, 2, segment);
}

/** EXIF saying only that an image is shown at `orientation`: TIFF's header and one entry. */
export function orientationExif(orientation: number, littleEndian = false): Uint8Array {
  const bytes = new Uint8Array(26);
  const tiff = new DataView(bytes.buffer);
  tiff.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, littleEndian);
  tiff.setUint32(4, 8, littleEndian);
  tiff.setUint16(8, 1, littleEndian);
  // Orientation: one short.
  tiff.setUint16(10, 0x0112, littleEndian);
  tiff.setUint16(12, 3, littleEndian);
  tiff.setUint32(14, 1, littleEndian);
  tiff.setUint16(18, orientation, littleEndian);
  return bytes;
}

/**
 * One of a site's own components (C1, ADR 0028) for a test: an element named "Own" with a text
 * field, `descriptor` over its own, as a site's file keeps it. Checked as a file's is, so a test
 * never builds one no file could hold.
 */
export function testComponent(
  id: string,
  descriptor: Partial<StoredComponent["descriptor"]> = {},
): StoredComponent {
  return storedComponentSchema.parse({
    id,
    type: `custom:${id}`,
    source: "export default function Own() { return null; }",
    descriptor: {
      label: "Own",
      place: "element",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: { text: "New" },
      ...descriptor,
    },
    contract: COMPONENT_CONTRACT,
    kept: false,
  });
}

/**
 * One of a site's own components with a list, "Team cards": each member has a name, and a picture, a
 * link and a rich text of their own (#2942). `defaults` are a new member's.
 */
export const teamComponent = (defaults: Readonly<Record<string, string>> = {}): StoredComponent =>
  testComponent("teamcards0000000", {
    label: "Team cards",
    place: "section",
    fields: {
      members: {
        kind: "list",
        label: "Members",
        itemLabel: "Member",
        fields: {
          name: { kind: "text", label: "Name" },
          photo: { kind: "media", label: "Photo" },
          more: { kind: "link", label: "More" },
          bio: { kind: "richtext", label: "Bio" },
        },
        defaults,
      },
    },
    defaults: {},
  });

/** A PNG chunk of `type` holding `data`: its length, its type, `data` and its checksum. */
export function pngChunk(type: string, data: Uint8Array = new Uint8Array()): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(ascii(type), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  return chunk;
}

/** Where a PNG's IHDR chunk, always its first, ends: its signature (8 bytes), then the chunk. */
export const PNG_HEADER_END = 33;

/** `png` with `chunks` put straight after its header, before its image data. */
export const withPngChunks = (png: Uint8Array, ...chunks: readonly Uint8Array[]) =>
  withInserted(png, PNG_HEADER_END, ...chunks);

/** `png` saying it's shown at `orientation` (EXIF's 1 to 8); its pixels stay as they are (#2792). */
export const withPngOrientation = (png: Uint8Array, orientation: number, littleEndian = false) =>
  withPngChunks(png, pngChunk("eXIf", orientationExif(orientation, littleEndian)));

/** `letters`, each as its one byte. */
export const ascii = (letters: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(letters, (letter) => letter.charCodeAt(0));

/** A box of a HEIF file: its size and `type` (four letters), then `data`. */
export function heifBox(type: string, ...data: readonly Uint8Array[]): Uint8Array {
  const box = withInserted(new Uint8Array(8), 8, ...data);
  new DataView(box.buffer).setUint32(0, box.length);
  box.set(ascii(type), 4);
  return box;
}

/** A HEIF file's first box: its main brand, then the others it lists. */
export const heifBrands = (main: string, ...others: readonly string[]): Uint8Array =>
  heifBox("ftyp", ascii(main), new Uint8Array(4), ...others.map(ascii));

/**
 * A HEIF file's `meta` box: its pictures' `types`, by ids from 1, and the id of its `main` one. As a
 * phone writes it, or `wide`, with the four-byte ids and counts of the boxes' later version.
 */
export function heifItems(
  types: readonly string[],
  { main = 1, wide = false }: { readonly main?: number; readonly wide?: boolean } = {},
): Uint8Array {
  const number = (value: number) =>
    wide
      ? new Uint8Array([value >>> 24, value >>> 16, value >>> 8, value])
      : new Uint8Array([value >>> 8, value]);
  const versioned = (version: number) => new Uint8Array([version, 0, 0, 0]);
  const items = types.map((type, index) =>
    heifBox("infe", versioned(wide ? 3 : 2), number(index + 1), new Uint8Array(2), ascii(type)),
  );
  return heifBox(
    "meta",
    versioned(0),
    heifBox("pitm", versioned(wide ? 1 : 0), number(main)),
    heifBox("iinf", versioned(wide ? 1 : 0), number(types.length), ...items),
  );
}

/**
 * The start of a HEIC as an iPhone saves one (#2964): its brands, and a main picture that's a grid of
 * HEVC tiles. Enough to be told apart, not to be decoded: no real photo is in the repository.
 */
export function heicHeader(): Uint8Array {
  const brands = heifBrands("heic", "mif1", "MiHE", "miaf", "MiHB", "heic");
  return withInserted(brands, brands.length, heifItems(["grid", "hvc1", "hvc1"]));
}

/** A WebP chunk of `type` (four letters) holding `data`, with the byte that evens it out. */
export function webpChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(8 + data.length + (data.length % 2));
  chunk.set(ascii(type));
  new DataView(chunk.buffer).setUint32(4, data.length, true);
  chunk.set(data, 8);
  return chunk;
}

/** A WebP file of `chunks`: its RIFF header, then each. */
export function webpOf(...chunks: readonly Uint8Array[]): Uint8Array {
  const data = withInserted(ascii("WEBP"), 4, ...chunks);
  return webpChunk("RIFF", data);
}

/** The VP8X chunk of a WebP of `width` × `height`, with its `flags`: 0x02 says it's animated. */
export function webpExtended(width: number, height: number, flags = 0): Uint8Array {
  const data = new Uint8Array(10);
  const view = new DataView(data.buffer);
  data[0] = flags;
  // Three bytes each, low first.
  view.setUint32(4, width - 1, true);
  view.setUint16(7, (height - 1) & 0xffff, true);
  view.setUint8(9, (height - 1) >> 16);
  return webpChunk("VP8X", data);
}

/**
 * The start of a WebP's picture, claiming `width` × `height`: enough for its size to be read, not
 * to be decoded. `lossless` as a logo is saved, and then `transparent` in the same chunk.
 */
export function webpPicture(
  width: number,
  height: number,
  { lossless = false, transparent = false } = {},
): Uint8Array {
  const data = new Uint8Array(10);
  const view = new DataView(data.buffer);
  if (lossless) {
    data[0] = 0x2f;
    const bits = (width - 1) | ((height - 1) << 14) | (transparent ? 1 << 28 : 0);
    view.setUint32(1, bits >>> 0, true);
    return webpChunk("VP8L", data);
  }
  data.set([0, 0, 0, 0x9d, 0x01, 0x2a]);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  return webpChunk("VP8 ", data);
}

/** `webp` saying it's shown at `orientation`: one as simple as can be, or extended already. */
export function withWebpOrientation(
  webp: Uint8Array,
  size: { readonly width: number; readonly height: number },
  orientation: number,
): Uint8Array {
  const exif = webpChunk("EXIF", orientationExif(orientation));
  const extended = webp[15] === 0x58; // "VP8X", its first chunk of 18 bytes.
  const flags = extended ? (webp[20] ?? 0) : 0;
  // 0x08: it has EXIF.
  const header = webpExtended(size.width, size.height, flags | 0x08);
  return webpOf(header, webp.subarray(extended ? 30 : 12), exif);
}

type Props = Readonly<Record<string, unknown>>;

/** A picture behind a section, gone from Media, under the overlay named. */
const pictured = (overlayColor: string, overlay = "60"): Props => ({
  backgroundImage: { mediaId: "gone" },
  overlay,
  overlayColor,
});
const GRADIENT = { lookGradientDirection: "toRight" } as const;

/**
 * Everything someone can choose that changes what a section draws its text on at rest, by name
 * (#3026): each kind is drawn on each, by the tests of what's said of it (`textDownTo`) and by those
 * of what a browser draws.
 */
export const GROUNDS: Readonly<Record<string, Props>> = {
  "the page": {},
  "a surface": { lookBackground: "base-200" },
  Brand: { lookBackground: "primary" },
  "a shade": { lookBackground: "primary-200" },
  "a colour off the theme": { lookBackground: "[#1f6feb]" },
  "a faint Brand": { lookBackground: "primary/20" },
  "a see-through Accent": { lookBackground: "accent/80" },
  "a see-through shade": { lookBackground: "accent-800/80" },
  "a gradient": GRADIENT,
  "a gradient seen through": { ...GRADIENT, lookGradientFrom: "primary/30" },
  "a gradient seen through, over a surface": {
    ...GRADIENT,
    lookGradientFrom: "primary/30",
    lookGradientTo: "accent/50",
    lookBackground: "base-300",
  },
  "a picture under Neutral": pictured("neutral"),
  "a picture under Page": pictured("base", "20"),
};

/** An element's own Background on each of those: none, a solid one and one that shows them. */
export const OWN_GROUNDS: readonly Props[] = [
  {},
  { lookBackground: "accent" },
  { lookBackground: "secondary/30" },
];
