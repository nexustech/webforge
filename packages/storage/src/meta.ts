import {
  DEFAULT_EXPORT_CHOICES,
  editorModeSchema,
  exportChoicesSchema,
  publishDestinationsFrom,
  publishDestinationsSchema,
  siteCheckIgnoredSchema,
} from "@webforge/model";
import { z } from "zod";

/**
 * One of the site's own settings outside its document (#1992), in the `meta` table: where it's
 * kept, how it's checked, and whether a site's package and ZIP carry it.
 */
type MetaEntry<S extends z.ZodType, F, P extends boolean> = {
  /** The `meta` table's key for it. */
  readonly key: string;
  /** What it may be: a write is checked with it, and so is a read unless `read` says otherwise. */
  readonly schema: S;
  /** What a read gives when the file has none, or one `schema` doesn't take. */
  readonly fallback: F;
  /** Kept as JSON, or as the string itself. */
  readonly json: boolean;
  /**
   * Carried by a site's package and ZIP (A26), so a round trip keeps it. A setting that ties the
   * site to where it lives, such as where it's published, isn't: a copy starts without it.
   */
  readonly packaged: P;
  /** A read more lenient than `schema`, keeping what it can of a damaged value. */
  readonly read?: (stored: unknown) => z.output<S>;
};

/** Any setting's entry, as `readMeta` and `writeMeta` handle them all. */
export type AnyMetaEntry = {
  readonly key: string;
  readonly schema: z.ZodType;
  readonly fallback: unknown;
  readonly json: boolean;
  readonly packaged: boolean;
  readonly read?: (stored: unknown) => unknown;
};

/** `entry`, with its types checked against each other. */
const entry = <S extends z.ZodType, F, P extends boolean>(entry: MetaEntry<S, F, P>) => entry;

/**
 * The site's own settings outside its document, each read and written through `ProjectStore`'s
 * `readMeta` and `writeMeta` (#1992). Each is checked when read, so a bad value never stops the file
 * opening; the file's checks on opening take any string for them. The names of those `packaged`
 * are the keys of the `project` field of a package and of a ZIP's `manifest.json`
 * (`SITE_ZIP_MANIFEST`), so they mustn't change.
 *
 * A new setting is an entry here, and more than that: an older build's checks on opening refuse a
 * file whose `meta` holds a key they don't know, so a new key needs a format step (a new
 * `FORMAT_VERSION`, with its fixture). A new `packaged` one also breaks reading a ZIP an earlier
 * build wrote, which hasn't the key: give it an optional key in the package's schema, read as its
 * fallback when it's missing.
 */
export const META = {
  /** The editor's mode for this site; Design until someone switches it. */
  editorMode: entry({
    key: "editor_mode",
    schema: editorModeSchema,
    fallback: "design" as const,
    json: false,
    packaged: true,
  }),
  /** What the person last chose when exporting this site; the defaults until then. */
  exportChoices: entry({
    key: "export_choices",
    schema: exportChoicesSchema,
    fallback: DEFAULT_EXPORT_CHOICES,
    json: true,
    packaged: true,
  }),
  /** What the person ignored in Site Check (3.6), by finding; nothing until then. */
  siteCheckIgnored: entry({
    key: "site_check_ignored",
    schema: siteCheckIgnoredSchema,
    fallback: [] as string[],
    json: true,
    packaged: true,
  }),
  /**
   * When this site last went live (4.5): ISO 8601, UTC, or `undefined` if it never has. Kept apart
   * from the versions, so deleting the one a publish saved doesn't lose it; Site Check reads it
   * for the year a published site shows (F-CM-8).
   */
  lastPublishedAt: entry({
    key: "last_published_at",
    schema: z.iso.datetime(),
    fallback: undefined,
    json: false,
    packaged: false,
  }),
  /**
   * Where this site is published to (4.4a, ADR 0018 §2): beside the site document, so never undone
   * or copied into a version. A damaged entry is left out, keeping the others; none until then.
   * Not carried: a copy adds its own, so it can't publish over the original's folder unasked.
   */
  publishDestinations: entry({
    key: "publish_destinations",
    schema: publishDestinationsSchema,
    fallback: [],
    json: true,
    packaged: false,
    read: publishDestinationsFrom,
  }),
};

/** The name of one of the site's settings in {@link META}. */
export type MetaName = keyof typeof META;

/** `T`, with a list as a readonly one: a write takes either. */
type Writable<T> = T extends readonly (infer U)[] ? readonly U[] : T;

/** What `writeMeta` takes for setting `K`. */
export type MetaValue<K extends MetaName> = Writable<z.input<(typeof META)[K]["schema"]>>;

/** What `readMeta` gives for setting `K`: its value, or its fallback. */
export type MetaRead<K extends MetaName> =
  | z.output<(typeof META)[K]["schema"]>
  | (typeof META)[K]["fallback"];

/** Every setting's `meta` key. */
export const META_KEYS = Object.values(META).map((each) => each.key);

/**
 * {@link META}'s entry for `name`, which must be one of its own: never `constructor` or another
 * name an object has from its prototype (#1968).
 */
export function metaEntry(name: string): AnyMetaEntry {
  if (!Object.hasOwn(META, name)) throw new TypeError(`"${name}" isn't one of the site's settings`);
  return META[name as MetaName];
}

/** Records one of the site's settings, over the one there, if any. */
export const UPSERT_META = `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`;

/**
 * {@link UPSERT_META}'s parameters for setting `name` as `value`, checked first: `ProjectStore` and
 * `buildSiteFile` both record a setting with it (#2751).
 */
export function metaRow<K extends MetaName>(
  name: K,
  value: MetaValue<K>,
): readonly [string, string] {
  const entry = metaEntry(name);
  const checked: unknown = entry.schema.parse(value);
  return [entry.key, entry.json ? JSON.stringify(checked) : z.string().parse(checked)];
}

/** The name of a setting a site's package and ZIP carry. */
export type PackagedMetaName = {
  [K in MetaName]: (typeof META)[K]["packaged"] extends true ? K : never;
}[MetaName];

/** The names of the settings a site's package and ZIP carry, in `META`'s order. */
export const PACKAGED_META = (Object.keys(META) as MetaName[]).filter(
  (name): name is PackagedMetaName => META[name].packaged,
);
