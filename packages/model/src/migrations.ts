import { WebforgeError } from "@webforge/errors";
import {
  OLDEST_SITE_FORMAT,
  SITE_FORMAT_VERSION,
  type SiteDoc,
  siteDocSchema,
} from "./site-doc.js";

/**
 * Why a site document could not be loaded.
 * - `invalid`: not a site, or a site that fails the schema after migration.
 * - `newer-format`: saved by a newer Webforge; open it read-only and ask the user to update.
 * - `older-format`: saved by a prerelease before {@link OLDEST_SITE_FORMAT} (5.53); the release
 *   named in the message (0.6.0) still opens it and saves it at a format this build reads.
 */
export type SiteFormatErrorCode = "invalid" | "newer-format" | "older-format";

/** A site document that cannot be loaded. The message is for developers; `code` says what. */
export class SiteFormatError extends WebforgeError<SiteFormatErrorCode> {
  override readonly name = "SiteFormatError";
  /** The document's format version, when it had a readable one. */
  readonly formatVersion: number | undefined;

  constructor(
    code: SiteFormatErrorCode,
    message: string,
    formatVersion?: number,
    options?: ErrorOptions,
  ) {
    super(code, message, options);
    this.formatVersion = formatVersion;
  }
}

/** A site document as JSON, before it is validated. */
export type RawSite = { readonly formatVersion: number } & Record<string, unknown>;

/**
 * Turns a site of format version `n` into version `n + 1`. Migrations are pure: they get a copy
 * they may change and return the new document, with `formatVersion` raised by one.
 */
export type SiteMigration = (site: RawSite) => RawSite;

/**
 * The migration chain (06, F2), keyed by the version each step migrates *from*: `MIGRATIONS[24]`
 * turns version 24 into version 25. Every bump of {@link SITE_FORMAT_VERSION} adds one step and a
 * fixture in `test/fixtures/v<n>/`. The steps from formats before {@link OLDEST_SITE_FORMAT} were
 * removed once, for the beta (5.53, ADR 0012); from then on, fixtures are never deleted, so every
 * site from the beta on keeps opening.
 */
export const MIGRATIONS: Readonly<Record<number, SiteMigration>> = {
  24: themeAnimations,
  25: siteComponents,
  26: featureRows,
  27: testimonialLayouts,
  28: richListItems,
  29: appOrProduct,
  30: galleryRow,
  31: logosStrip,
  32: playfulLook,
};

/**
 * Format 24 → 25 (MO-1, 5.44): a theme may set the site's Animations (`animations`). No older
 * site's theme has it, so nothing changes but the version: a build that reads only format 24
 * refuses a site with it as from a newer version, rather than drop it.
 */
function themeAnimations(site: RawSite): RawSite {
  return { ...site, formatVersion: 25 };
}

/**
 * Format 25 → 26 (C1, ADR 0028 point 6): a site keeps its own components, in a `components` part.
 * An older site has none. One that has the part already (a hand-edited file, or the clipboard's
 * carrier) keeps it as it is, for the schema to check. A build that reads only format 25 refuses a
 * site with it as from a newer version, rather than drop its components.
 */
function siteComponents(site: RawSite): RawSite {
  return { components: {}, ...site, formatVersion: 26 };
}

/**
 * Format 26 → 27 (#1635): a Features section's layout may be `rows`. No older site has it, so
 * nothing changes but the version: a build that reads only format 26 refuses a site with it as from
 * a newer version, rather than draw the rows as cards.
 */
function featureRows(site: RawSite): RawSite {
  return { ...site, formatVersion: 27 };
}

/**
 * Format 27 → 28 (#1597, #1601): Testimonials gains two layouts, *One at a time* and *Wall*. No
 * older site has them, so nothing changes but the version, as for Features' rows.
 */
function testimonialLayouts(site: RawSite): RawSite {
  return { ...site, formatVersion: 28 };
}

/**
 * Format 28 → 29 (#2942): the items of a list in a site's own component may hold a picture, a link
 * and rich text. No older site has a component that says so, so nothing changes but the version:
 * a build that reads only format 28 refuses a site with one as from a newer version, rather than
 * as damaged.
 */
function richListItems(site: RawSite): RawSite {
  return { ...site, formatVersion: 29 };
}

/**
 * Format 29 → 30 (#1634): a business may be a new app or product (`Organization`). No older site
 * has that kind, so nothing changes but the version: a build that reads only format 29 refuses a
 * site with it as from a newer version, rather than as damaged.
 */
function appOrProduct(site: RawSite): RawSite {
  return { ...site, formatVersion: 30 };
}

/**
 * Format 30 → 31 (#1667): a Gallery's layout may be `row`. No older site has it, so nothing changes
 * but the version: a build that reads only format 30 refuses a site with it as from a newer version,
 * rather than draw the row as a grid.
 */
function galleryRow(site: RawSite): RawSite {
  return { ...site, formatVersion: 31 };
}

/**
 * Format 31 → 32 (#2093): a Logos section's layout may be `strip`. No older site has it, so nothing
 * changes but the version: a build that reads only format 31 refuses a site with it as from a newer
 * version, rather than draw the strip as a row that never moves.
 */
function logosStrip(site: RawSite): RawSite {
  return { ...site, formatVersion: 32 };
}

/**
 * Format 32 → 33, one step for five changes: a List's `style` may be `tags` (#1574), a Steps
 * section's layout `cards`, and cards may take turns in the theme's colours (#1571), a theme's shadow
 * may be `hard` (#1570), and a picture, a button or an icon may tilt (#1572). No older site has any,
 * so nothing changes but the version: a build that reads only format 32 refuses a site with one as
 * from a newer version, rather than draw it another way and save it so.
 */
function playfulLook(site: RawSite): RawSite {
  return { ...site, formatVersion: 33 };
}

/** Options of {@link migrateSiteWith}; {@link SITE_CHAIN} is this build's. */
export type MigrateOptions = {
  readonly migrations: Readonly<Record<number, SiteMigration>>;
  readonly currentVersion: number;
  /** The oldest version read; older is refused as `older-format`. Any the chain has, without. */
  readonly oldestVersion?: number;
};

/** This build's chain: its steps, its format and its floor. */
export const SITE_CHAIN: MigrateOptions = {
  migrations: MIGRATIONS,
  currentVersion: SITE_FORMAT_VERSION,
  oldestVersion: OLDEST_SITE_FORMAT,
};

function readVersion(raw: unknown): number {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new SiteFormatError("invalid", "The site is not an object");
  }
  const version = (raw as { formatVersion?: unknown }).formatVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new SiteFormatError("invalid", "The site has no valid format version");
  }
  return version;
}

/**
 * Brings a site document of any older format version up to `currentVersion` by running the chain
 * step by step, without validating the result. Throws {@link SiteFormatError} for documents that
 * aren't sites, are newer than this build or older than its floor, or have a gap in the chain.
 */
export function migrateSiteWith(raw: unknown, options: MigrateOptions): RawSite {
  let version = readVersion(raw);
  if (options.oldestVersion !== undefined && version < options.oldestVersion) {
    throw new SiteFormatError(
      "older-format",
      `The site has format ${version}; this build reads from ${options.oldestVersion}`,
      version,
    );
  }
  if (version > options.currentVersion) {
    throw new SiteFormatError(
      "newer-format",
      `The site has format ${version}; this build reads up to ${options.currentVersion}`,
      version,
    );
  }
  if (version === options.currentVersion) {
    return raw as RawSite;
  }
  let site: RawSite;
  try {
    // A deep copy (site documents are JSON), so migrations may change what they get without
    // touching the caller's data.
    site = JSON.parse(JSON.stringify(raw)) as RawSite;
  } catch (cause) {
    throw new SiteFormatError("invalid", "The site is not JSON", version, { cause });
  }
  while (version < options.currentVersion) {
    const step = options.migrations[version];
    if (step === undefined) {
      throw new SiteFormatError("invalid", `No migration from format ${version}`, version);
    }
    try {
      site = step(site);
    } catch (cause) {
      // A step meets data its version should never have had, e.g. a hand-edited file. The cause
      // tells that apart from a bug in the step, in the local crash report.
      throw new SiteFormatError("invalid", `Migration from format ${version} failed`, version, {
        cause,
      });
    }
    if (site.formatVersion !== version + 1) {
      throw new SiteFormatError(
        "invalid",
        `Migration from format ${version} did not bump it`,
        version,
      );
    }
    version = site.formatVersion;
  }
  return site;
}

/**
 * Loads a site document from outside (a `.wforge` file, a version, a ZIP import): migrates it to
 * {@link SITE_FORMAT_VERSION}, then validates it with {@link siteDocSchema}. Old versions are
 * migrated lazily, when they are opened, previewed or restored.
 */
export function migrateSite(raw: unknown): SiteDoc {
  try {
    return migrateAndValidate(raw);
  } catch (error) {
    // Anything else a malformed file can cause (a RangeError from code that recurses, R14) is
    // an invalid site too, never a raw error. The cause stays for the local crash report: a bug
    // in this build reads differently from a bad file there.
    if (error instanceof SiteFormatError) throw error;
    throw new SiteFormatError("invalid", "The site could not be read", undefined, {
      cause: error,
    });
  }
}

function migrateAndValidate(raw: unknown): SiteDoc {
  const migrated = migrateSiteWith(raw, SITE_CHAIN);
  const result = siteDocSchema.safeParse(migrated);
  if (!result.success) {
    // Issue paths and codes only: messages can quote slugs or names, which are the user's content.
    const issues = result.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".")}: ${issue.code}`)
      .join("; ");
    // No `cause`: the zod error's messages would reach the logs with it.
    // migrateSiteWith has checked that `raw` has a valid format version.
    const version = readVersion(raw);
    throw new SiteFormatError("invalid", `The site fails validation: ${issues}`, version);
  }
  return result.data;
}
