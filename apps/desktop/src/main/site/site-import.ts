import type { ImageConversion, MediaMeta } from "@webforge/model";
import type {
  ImportSource,
  PreparedImport,
  PrepareOutcome,
} from "../../shared/storage-writer-protocol.js";
import { log } from "../log.js";
import type { StoreAssetResult } from "./site-media.js";
import type { SiteStore } from "./site-store.js";

// Importing a file into the open site (1.16, R13b). Apart from the rest of a site's Media
// (`site-media.ts`), as the session loads it with the first file added (#892).

/**
 * What came of importing a file into the open site (R13b): stored, with what the storage writer
 * learnt of it, and the name it's stored by; not a file Media takes; not a file at all; stopped;
 * or why it couldn't be stored. A picture made usable (#2861) says how, with `conversion`.
 */
export type ImportFileResult =
  | ({
      readonly status: "stored";
      readonly fileName: string;
      readonly conversion?: ImageConversion;
    } & Omit<PreparedImport, "status" | "token">)
  | { readonly status: "canceled" }
  | Extract<PrepareOutcome, { status: "rejected" | "skipped" }>
  | Extract<StoreAssetResult, { status: "failed" }>;

/** Where an imported file's bytes come from: a file the main process found, or bytes. */
export type { ImportSource };

function importFailed(): Extract<StoreAssetResult, { status: "failed" }> {
  log.error("Webforge could not store an imported file");
  return { status: "failed", reason: "unknown" };
}

/** How a file is imported: see {@link importFile}. */
export type ImportFileOptions = {
  /** The only kind of file wanted (#2752). */
  readonly kind?: MediaMeta["kind"];
  /** Stops it while its picture is converted; past that it's stored. */
  readonly signal?: AbortSignal;
};

/** The endings of each type of picture, and the one it's given. */
const ENDINGS = {
  "image/jpeg": { given: ".jpg", own: /\.jpe?g$/i },
  "image/png": { given: ".png", own: /\.png$/i },
} as const;

/**
 * `fileName` with the ending of what it was made into, unless it has it already: a WebP saved from
 * a web page is often named as a JPEG.
 */
function nameAs(fileName: string, { mimeType, why }: ImageConversion): string {
  const { given, own } = ENDINGS[mimeType];
  if (!why.type || own.test(fileName)) return fileName;
  return `${fileName.replace(/\.(webp|jpe?g|png)$/i, "").slice(0, 250) || "image"}${given}`;
}

/** An import ready to store, by the name it's stored by; see {@link ImportFileResult}. */
type ReadyImport = PreparedImport & {
  readonly fileName: string;
  readonly conversion?: ImageConversion;
};

/**
 * Reads, checks and hashes a file, outside the gate: saves go on meanwhile, however slow the file
 * is to read (a network share), and a file that never opens holds up only its import. A picture a
 * site can't use as it is (#2861) is made into one it can, and that is checked as any file is.
 */
async function prepareFile(
  site: SiteStore,
  fileName: string,
  source: ImportSource,
  { kind, signal }: ImportFileOptions,
): Promise<ReadyImport | Exclude<ImportFileResult, { status: "stored" }>> {
  const prepared = await site.writer.ask("prepare", { fileName, source, kind });
  if (prepared.status === "failed") return importFailed();
  if (prepared.status === "prepared") return { ...prepared, fileName };
  if (prepared.status !== "convert") return prepared;
  const { data } = prepared;
  let { to } = prepared;
  let converted = await site.pictures.convert(data, to, signal);
  if (converted.status === "failed" && converted.reason === "too-heavy" && to.lighter) {
    const { lighter, ...first } = to;
    to = { ...first, ...lighter, why: { ...first.why, size: "large" } };
    converted = await site.pictures.convert(data, to, signal);
  }
  // The site may have closed, which stops it too.
  const stale = site.staleReason();
  if (stale !== undefined) return { status: "failed", reason: stale };
  if (converted.status === "canceled") return converted;
  if (converted.status === "failed") {
    // The picture itself was within Media's limit, so it isn't told it was too large.
    const { reason } = converted;
    return { status: "rejected", reason: reason === "too-heavy" ? "not-converted" : reason };
  }
  const name = nameAs(fileName, to);
  const made = await site.writer.ask("prepare", {
    fileName: name,
    source: { data: converted.data },
    kind: "image",
  });
  if (made.status === "failed") return importFailed();
  if (made.status === "prepared") {
    const { media } = made;
    if (
      media.kind === "image" &&
      media.mimeType === to.mimeType &&
      media.width === to.width &&
      media.height === to.height
    ) {
      return { ...made, fileName: name, conversion: to };
    }
    site.writer.discard(made);
  }
  // Not what was asked for: one is never converted twice.
  return { status: "rejected", reason: "not-converted" };
}

/** Imports a file as Media item `mediaId`'s asset (1.16, R13b). */
export async function importFile(
  site: SiteStore,
  mediaId: string,
  fileName: string,
  source: ImportSource,
  options: ImportFileOptions = {},
): Promise<ImportFileResult> {
  // Asked per file, after the call may have waited, as well as before it (R6, R13b).
  const stale = site.staleReason();
  if (stale !== undefined) return { status: "failed", reason: stale };
  const prepared = await prepareFile(site, fileName, source, options);
  if (prepared.status !== "prepared") return prepared;
  // Then store it alone, the bytes and the asset together: the main process's reads and saves
  // wait at the gate, as promises, and nothing of the import is written on its thread.
  const stored = await site.writerTurn<ImportFileResult | "stored" | "not-stored">(
    async (sitePath, writer) => {
      const outcome = await writer.ask("store", {
        prepared: prepared.token,
        sitePath,
        mediaId,
        originalName: prepared.fileName,
      });
      return outcome.status === "stored" ? "stored" : "not-stored";
    },
    (reason) => {
      site.writer.discard(prepared);
      return { status: "failed", reason };
    },
  );
  if (stored === "not-stored") return importFailed();
  if (stored !== "stored") return stored;
  const { token: _token, status: _status, ...facts } = prepared;
  return { status: "stored", ...facts };
}
