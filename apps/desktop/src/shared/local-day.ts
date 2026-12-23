/**
 * The calendar day of `at` (now, if not given) on this computer, as the site format writes a day:
 * `2026-10-28`. Main's daily version and the renderer's page dates both count days by it (#2746).
 */
export function localDay(at = new Date()): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}
