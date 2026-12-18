// Which pull requests are docs-only (#1997): their CI runs nothing but "CI passed" and the help
// pages' check, and the merge queue updates them first. ci.yml's `changes` job and merge-queue.yml's
// `docs_only` write the same two rules in shell; docs-only.test.ts keeps them in step.
// Imported as `@webforge/tools/lib/docs-only`.

/** A file no code, test or story reads: the docs, the spec, the research and any Markdown. */
export const DOCS_FILE = /^(docs|spec|research)\/|\.md$/;

/**
 * A docs page a unit test reads, so a change to it is a change to code: `docs/components.md`, whose
 * worked example `packages/site-components/src/section-items.example.test.tsx` checks word for word.
 * A PR that changes one is never docs-only, or rewording it could merge green and fail `main`.
 */
export const TESTED_DOCS = /^docs\/components\.md$/;

/** Whether a PR changing `files` is docs-only ({@link DOCS_FILE}, but no {@link TESTED_DOCS}). */
export function isDocsOnly(files: readonly string[]): boolean {
  return (
    files.every((file) => DOCS_FILE.test(file)) && !files.some((file) => TESTED_DOCS.test(file))
  );
}
