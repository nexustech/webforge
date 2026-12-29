/**
 * A small line icon for a component's own buttons (a carousel's, the lightbox's, an embed's, the
 * announcement's close), drawn inline so the site needs no icon font (C8, #988): `path` stroked in
 * the text's colour, `size` pixels square, hidden from screen readers as its button is labelled.
 *
 * `turns`, for an arrow to what's before or after: it points the other way where text runs from
 * right to left (#2984). By `:dir()`, not Tailwind's `rtl:`, which also turns one set from left to
 * right inside a page set from right to left. A browser without `:dir()` (Chrome before 120, Safari
 * before 16.4) draws it as it is.
 */
export function StrokeIcon({
  path,
  size = 20,
  turns = false,
}: {
  readonly path: string;
  readonly size?: number;
  readonly turns?: boolean;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={String(size)}
      height={String(size)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={turns ? "[&:dir(rtl)]:-scale-x-100" : undefined}
    >
      <path d={path} />
    </svg>
  );
}
