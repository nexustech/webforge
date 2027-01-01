import { cn } from "@webforge/editor-ui";
import { plural } from "@webforge/i18n";
import { useId } from "react";
import type { ReportLines } from "./build-report.js";

/** The most lines shown whole, however long their names: more scroll. */
const SHOWN_WHOLE = 3;

/**
 * What a build warned of, under `title`: Export's report and *Your site is live* alike (#2937). A
 * long list scrolls by itself, so the dialog's title and buttons stay where they are: in a flex
 * column, it's as short as a small window needs it to be, down to its title and two lines or so, or
 * to `leastHeight`, a `min-h-…` class, where its title or its lines are longer (#3197).
 */
export function BuildReportList({
  title,
  issues,
  more,
  leastHeight = "min-h-24",
}: ReportLines & { readonly title: string; readonly leastHeight?: string }) {
  const id = useId();
  const long = issues.length > SHOWN_WHOLE;
  return (
    <section
      aria-labelledby={id}
      className={cn("flex flex-col gap-2 text-sm", long && leastHeight)}
    >
      <h3 id={id} className="font-medium">
        {title}
      </h3>
      <div
        // A region that scrolls takes the focus, so the keyboard can scroll it (axe). Its height
        // cuts a line at the fold, and how many more there were comes at its end, not under the cut.
        tabIndex={long ? 0 : undefined}
        className={cn(
          "space-y-2",
          long &&
            "max-h-60 min-h-0 overflow-y-auto rounded-sm outline-none focus-visible:focus-ring-inset",
        )}
      >
        <ul className="list-disc space-y-1 pl-5">
          {issues.map((issue, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same problem can be listed twice (two broken links on a page), and the list never reorders, so its place is its key.
            <li key={at} className="break-words">
              {issue}
            </li>
          ))}
        </ul>
        {more > 0 ? <p>{plural("export.report.more", more)}</p> : null}
      </div>
    </section>
  );
}
