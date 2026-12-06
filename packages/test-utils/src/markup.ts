/**
 * The `<img>` tags in `html` without a `src`, which the HTML standard requires (#1924): an
 * exported page should have none, so a test expects an empty list and sees any it finds.
 */
export function imagesWithoutSrc(html: string): string[] {
  return [...html.matchAll(/<img\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => !/\ssrc\s*=/i.test(tag));
}

/**
 * Each heading in `html` that goes down more than one level from the heading before it, as
 * "h1 → h3: Opening hours" (#1922). A page's first heading counts from none, so it should be its
 * `<h1>`. A list of headings with a gap leaves a screen reader's list with one, and a person who
 * moves by heading level misses what's under it (WCAG technique H42).
 */
export function headingSkips(html: string): string[] {
  const skips: string[] = [];
  let level = 0;
  for (const match of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const next = Number(match[1]);
    if (next > level + 1) {
      const text = (match[2] ?? "").replace(/<[^>]*>/g, "").trim();
      skips.push(`${level === 0 ? "none" : `h${level}`} → h${next}: ${text}`);
    }
    level = next;
  }
  return skips;
}
