import { t } from "./translate.js";

/**
 * Numbers in the app's language, English for now, not the computer's: "1.4 MB" in an English
 * sentence, never "1,4 MB".
 */
const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

/**
 * A file's size for people, the one way the editor writes it (#1732): "820 KB" under a megabyte
 * (at least "1 KB"), "1.4 MB" from one. A kilobyte is 1,000 bytes and a megabyte 1,000,000, as
 * macOS and the web count them and as the editor's limits are set (`MAX_MEDIA_BYTES`, Site Check's
 * 10 MB), so a size shown and a limit stated agree. Media, Version History, Site Check and the
 * export report all use it.
 */
export function formatFileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1_000));
  if (kilobytes < 1_000) return t("ui.fileSize.kb", { size: NUMBER.format(kilobytes) });
  return t("ui.fileSize.mb", { size: NUMBER.format(bytes / 1_000_000) });
}
