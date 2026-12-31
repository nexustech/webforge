import { appendFileSync } from "node:fs";

/** Adds Markdown to the job's summary on GitHub Actions (#2563); does nothing elsewhere. */
export function appendStepSummary(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file !== undefined && file !== "") appendFileSync(file, `${markdown}\n`);
}
