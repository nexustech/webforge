import { plural } from "@webforge/i18n";
import { useId } from "react";
import type { ReportLines } from "./build-report.js";

/** What a build warned of, under `title`: Export's report and *Your site is live* alike (#2937). */
export function BuildReportList({ title, issues, more }: ReportLines & { readonly title: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-2 text-sm">
      <h3 id={id} className="font-medium">
        {title}
      </h3>
      <ul className="list-disc space-y-1 pl-5">
        {issues.map((issue, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same problem can be listed twice (two broken links on a page), and the list never reorders, so its place is its key.
          <li key={at} className="break-words">
            {issue}
          </li>
        ))}
      </ul>
      {more > 0 ? <p>{plural("export.report.more", more)}</p> : null}
    </section>
  );
}
