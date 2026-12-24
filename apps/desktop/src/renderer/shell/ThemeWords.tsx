import type { ReactNode } from "react";

/** What names a theme's control, and what describes it: its words are no part of its name. */
export const themeWordsLabels = (id: string, about: string | undefined) => ({
  "aria-labelledby": `${id}-name`,
  ...(about === undefined ? {} : { "aria-describedby": `${id}-about` }),
});

/**
 * A theme to choose, in words (#2109): its name between `lead` and `aside`, and under it what it's
 * like and who it suits, on as many lines as it takes. Its control takes {@link themeWordsLabels}
 * with the same `id`, so a screen reader says the name, then the words.
 */
export function ThemeWords({
  id,
  name,
  about,
  lead,
  aside,
}: {
  readonly id: string;
  readonly name: string;
  /** None for one of the person's own themes, which may no longer look as it began. */
  readonly about: string | undefined;
  readonly lead?: ReactNode;
  readonly aside?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        {lead}
        <span id={`${id}-name`} className="flex min-w-0 flex-1 items-center gap-1">
          <span className="truncate">{name}</span>
          {aside}
        </span>
      </span>
      {about === undefined ? null : (
        <span id={`${id}-about`} className="text-xs font-normal text-muted-foreground">
          {about}
        </span>
      )}
    </span>
  );
}
