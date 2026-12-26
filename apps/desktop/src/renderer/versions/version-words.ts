import { formatNumber, type MessageKey, t } from "@webforge/i18n";
import { MAX_EXPORTED_IMAGE_HEIGHT, SITE_NAME_MAX, type SiteDoc } from "@webforge/model";
import type { VersionPreviewResult } from "../../shared/ipc/preview.js";
import type { VersionSummary } from "../../shared/ipc/versions.js";
import { imageFileName } from "../editor/image-file-name.js";

/** What a version {appName} saved is called, by why it saved it. */
const REASON_NAMES = {
  manual: "versionHistory.reason.manual",
  daily: "versionHistory.reason.daily",
  "before-restore": "versionHistory.reason.beforeRestore",
  "before-site-wide": "versionHistory.reason.beforeSiteWide",
  "on-publish": "versionHistory.reason.onPublish",
} as const satisfies Record<VersionSummary["reason"], MessageKey>;

/**
 * What the panel calls a version without the person's own name: the name it was saved with, or
 * why {appName} saved it. What an empty name in Rename… puts back (#1484).
 */
export const savedName = (version: Pick<VersionSummary, "name" | "reason">): string =>
  version.name === "" ? t(REASON_NAMES[version.reason]) : version.name;

/**
 * What the panel, and everything that names a version, calls it: the person's name from Rename…
 * (#1484), else {@link savedName}.
 */
export const versionName = (version: Pick<VersionSummary, "name" | "reason" | "renamed">): string =>
  version.renamed ?? savedName(version);

/**
 * `text` cut to at most `max` UTF-16 units, as the schemas count a string's length, never inside a
 * character.
 */
export function fit(text: string, max: number): string {
  let out = "";
  for (const character of text) {
    if (out.length + character.length > max) break;
    out += character;
  }
  return out;
}

/**
 * The name Open as New Site offers for a version's site: "Rosa's Bakery (Before the menu)", the
 * version's part cut short ("…") so it fits a site's name.
 */
export function newSiteName(site: string, version: string): string {
  const full = t("versionHistory.newSiteName", { site, version });
  const over = full.length - SITE_NAME_MAX;
  if (over <= 0) return full;
  const room = version.length - over - 1;
  return room > 0
    ? t("versionHistory.newSiteName", { site, version: `${fit(version, room).trimEnd()}…` })
    : fit(site, SITE_NAME_MAX).trim();
}

/** `at` (ISO 8601) as the person's computer writes a date and time ("6 Nov 2026, 20:41"). */
const dateTime = (at: string, locale?: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(at));

/** When a version was saved, as the person's computer writes a date and time ("6 Nov 2026, 20:41"). */
export const versionDate = (version: Pick<VersionSummary, "createdAt">, locale?: string): string =>
  dateTime(version.createdAt, locale);

/**
 * Where and when a version was last published (4.6b): "Published to My host, 6 Nov 2026, 20:41",
 * or without the destination once it's been removed; undefined for one never published.
 */
export function versionPublished(
  version: Pick<VersionSummary, "published">,
  locale?: string,
): string | undefined {
  const { published } = version;
  if (published === undefined) return undefined;
  const date = dateTime(published.at, locale);
  return published.to === undefined
    ? t("versionHistory.publishedOn", { date })
    : t("versionHistory.publishedTo", { destination: published.to, date });
}

/**
 * Why a version couldn't be previewed, and what to do (#2882): the page or image that stopped it,
 * named as in the version's own `site`, which the open one may no longer have.
 */
export function previewFailure(
  result: Extract<VersionPreviewResult, { status: "failed" }>,
  site: SiteDoc,
): string {
  switch (result.reason) {
    case "not-opened":
      return t("versionHistory.previewFailed");
    case "reserved-name":
      return t("versionHistory.previewFailed.reserved-name", { page: result.page ?? "" });
    case "unreadable-image":
      return t("versionHistory.previewFailed.unreadable-image", {
        image: imageFileName(result.image, site),
      });
    case "image-too-tall":
      return t("versionHistory.previewFailed.image-too-tall", {
        image: imageFileName(result.image, site),
        max: formatNumber(MAX_EXPORTED_IMAGE_HEIGHT),
      });
  }
}
