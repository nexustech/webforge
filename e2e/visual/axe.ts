import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * axe over the whole of `page`, by WCAG 2.1 A and AA's rules.
 *
 * `@axe-core/playwright` puts its results together in a second, blank page, which took over half of
 * its time on a story (#3084). Its `legacyMode` doesn't, but can't look inside a frame of another
 * origin; so a page with any frame is checked the longer way, and the rest give the same results
 * either way.
 */
export function checkWithAxe(page: Page): ReturnType<AxeBuilder["analyze"]> {
  return new AxeBuilder({ page })
    .setLegacyMode(page.frames().length === 1)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
}
