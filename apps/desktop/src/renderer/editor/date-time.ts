/** `at` (ISO 8601) as the person's computer writes a date and time ("6 Nov 2026, 20:41"). */
export const dateTime = (at: string, locale?: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(at));
