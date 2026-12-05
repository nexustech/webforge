/**
 * The `<img>` tags in `html` without a `src`, which the HTML standard requires (#1924): an
 * exported page should have none, so a test expects an empty list and sees any it finds.
 */
export function imagesWithoutSrc(html: string): string[] {
  return [...html.matchAll(/<img\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => !/\ssrc\s*=/i.test(tag));
}
