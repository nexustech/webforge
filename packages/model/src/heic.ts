import { u16, u32 } from "./image-size.js";

// Telling a HEIC, the photo most phones can save and no browser but Safari shows, from its bytes
// (#2964). Read from the boxes a HEIF file is made of (ISO/IEC 14496-12 and 23008-12), in place:
// nothing is decoded and nothing copied. A damaged file gives an answer, never an error.

/** Four letters read as a number, as {@link u32} reads them. */
const code = (letters: string): number =>
  [...letters].reduce((sum, letter) => sum * 256 + letter.charCodeAt(0), 0);

const FTYP = code("ftyp");
const META = code("meta");
const PITM = code("pitm");
const IINF = code("iinf");
const INFE = code("infe");

/** Brands that say a file's pictures are HEVC, the still ones' and the sequences'. */
const HEVC_BRANDS = new Set(
  ["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs"].map(code),
);
/** Brands of an AVIF: as its main brand, a file is one whatever else it lists. */
const AVIF_BRANDS = new Set(["avif", "avis"].map(code));
/** Brands of any HEIF, whatever its pictures are coded with. */
const GENERAL_BRANDS = new Set(["mif1", "msf1"].map(code));

/** Types of a picture coded with HEVC, and with AV1. */
const HEVC_ITEMS = new Set(["hvc1", "hev1"].map(code));
const AV1_ITEM = code("av01");
/** Types of a picture made of others in the file: a phone's is a grid of tiles. */
const MADE_OF_OTHERS = new Set(["grid", "iovl", "iden"].map(code));

/** The most brands, boxes at one level and items read: many times what a photo has. */
const MAX_BRANDS = 64;
const MAX_BOXES = 64;
const MAX_ITEMS = 4096;

/** A box: its type, and where what it holds starts and ends. */
type Box = { readonly type: number; readonly data: number; readonly end: number };

/**
 * The boxes from `at` to `end`, `most` at most. One that claims to end past `end` ends there, and
 * one smaller than its own header is the last, so each step moves on or stops.
 */
function* boxes(bytes: Uint8Array, at: number, end: number, most = MAX_BOXES): Generator<Box> {
  let from = at;
  for (let read = 0; read < most && from + 8 <= end; read += 1) {
    const size = u32(bytes, from);
    // 1 says its size follows, in eight bytes; 0, that it goes to the end.
    const header = size === 1 ? 16 : 8;
    const length =
      size === 1
        ? u32(bytes, from + 8) * 0x1_0000_0000 + u32(bytes, from + 12)
        : size === 0
          ? end - from
          : size;
    if (length < header) return;
    const boxEnd = Math.min(from + length, end);
    yield { type: u32(bytes, from + 4), data: Math.min(from + header, boxEnd), end: boxEnd };
    from = boxEnd;
  }
}

/** The first box of `type` from `at` to `end`. */
function boxOf(bytes: Uint8Array, type: number, at: number, end: number): Box | undefined {
  for (const box of boxes(bytes, at, end)) if (box.type === type) return box;
  return undefined;
}

/** What a file's main picture is coded with; `undefined` when it's neither, or can't be read. */
function mainPicture(bytes: Uint8Array): "hevc" | "av1" | undefined {
  const meta = boxOf(bytes, META, 0, bytes.length);
  if (meta === undefined) return undefined;
  // These boxes start with a version and flags, four bytes together.
  const main = boxOf(bytes, PITM, meta.data + 4, meta.end);
  const items = boxOf(bytes, IINF, meta.data + 4, meta.end);
  if (main === undefined || items === undefined) return undefined;
  const mainId = bytes[main.data] === 0 ? u16(bytes, main.data + 4) : u32(bytes, main.data + 4);
  let mainType: number | undefined;
  let hevc = false;
  let av1 = false;
  // After the count, which is two bytes or four.
  const first = items.data + (bytes[items.data] === 0 ? 6 : 8);
  for (const { type, data, end } of boxes(bytes, first, items.end, MAX_ITEMS)) {
    const version = bytes[data] ?? 0;
    // Earlier versions give no type. The id is two bytes, or four; two more, then the type.
    if (type !== INFE || version < 2) continue;
    const typeAt = data + (version === 2 ? 8 : 10);
    if (typeAt + 4 > end) continue;
    const itemType = u32(bytes, typeAt);
    hevc ||= HEVC_ITEMS.has(itemType);
    av1 ||= itemType === AV1_ITEM;
    if ((version === 2 ? u16(bytes, data + 4) : u32(bytes, data + 4)) === mainId) {
      mainType = itemType;
    }
  }
  if (mainType === undefined) return undefined;
  if (HEVC_ITEMS.has(mainType)) return "hevc";
  if (mainType === AV1_ITEM) return "av1";
  // Its tiles say, when they're all alike.
  if (!MADE_OF_OTHERS.has(mainType) || hevc === av1) return undefined;
  return hevc ? "hevc" : "av1";
}

/**
 * Whether `bytes` are a HEIC (#2964), whatever the file is named: a HEIF file that lists a HEVC
 * brand, unless its main picture is AV1; or that lists only a general one and has a main picture in
 * HEVC. So an AVIF and a video aren't, nor is a HEIF that holds a JPEG, unless it lists a HEVC brand
 * too. `bytes` may be only a file's start: what its first box lists is read as far as the box's own
 * size, or the bytes, go.
 */
export function looksLikeHeic(bytes: Uint8Array): boolean {
  const [first] = boxes(bytes, 0, bytes.length, 1);
  if (first?.type !== FTYP || first.data + 4 > first.end) return false;
  const mainBrand = u32(bytes, first.data);
  if (AVIF_BRANDS.has(mainBrand)) return false;
  let hevc = HEVC_BRANDS.has(mainBrand);
  let general = GENERAL_BRANDS.has(mainBrand);
  // After the main brand and its version, the others it's compatible with.
  const last = Math.min(first.end, first.data + 8 + 4 * MAX_BRANDS);
  for (let at = first.data + 8; at + 4 <= last; at += 4) {
    const brand = u32(bytes, at);
    hevc ||= HEVC_BRANDS.has(brand);
    general ||= GENERAL_BRANDS.has(brand);
  }
  if (hevc) return mainPicture(bytes) !== "av1";
  return general && mainPicture(bytes) === "hevc";
}
