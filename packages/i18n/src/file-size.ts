import { t } from "./translate.js";

/**
 * Numbers in the app's language, English for now, not the computer's: "1.4 MB" in an English
 * sentence, never "1,4 MB".
 */
const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

/**
 * A file's size for people, the one way the editor writes it (#1732): "820 KB" under a megabyte
 * (at least "1 KB"), "1.4 MB" from one, "1.2 GB" from a gigabyte (#1775).
 * A size is never written "1000 KB" or "1,000 MB": one that would round to it is the next unit's. A kilobyte is 1,000 bytes and a megabyte 1,000,000, as
 * macOS and the web count them and as the editor's limits are set (`MAX_MEDIA_BYTES`, Site Check's
 * 10 MB), so a size shown and a limit stated agree. Media, Version History, Site Check and the
 * export report all use it.
 */
export function formatFileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1_000));
  if (kilobytes < 1_000) return t("ui.fileSize.kb", { size: NUMBER.format(kilobytes) });
  // As it would be written, to a tenth: 999,950,000 bytes would read "1,000 MB", so it's "1 GB".
  const megabytes = Math.round(bytes / 100_000) / 10;
  if (megabytes < 1_000) return t("ui.fileSize.mb", { size: NUMBER.format(megabytes) });
  return t("ui.fileSize.gb", { size: NUMBER.format(bytes / 1_000_000_000) });
}
