import { t } from "@webforge/i18n";
import type { ComponentProblem } from "@webforge/model";
import { problemWords } from "@webforge/site-components/catalogue-data";

/** What the code's own error said, or TypeScript of it (#2167), marked as that one's words. */
const saidOf = ({ code }: ComponentProblem, details: string): string =>
  code === "type-other"
    ? t("componentImport.typeDetails", { details })
    : t("componentImport.details", { details });

/** A problem as text: its line, what's wrong, and what the code's own error said, marked as that. */
export function problemText(problem: ComponentProblem): string {
  const { line, details } = problem;
  const words = problemWords(problem);
  return [
    line === undefined ? words : t("componentImport.atLine", { line, problem: words }),
    ...(details === undefined ? [] : [saidOf(problem, details)]),
  ].join("\n");
}

/** One thing a check found, with its line and what the code's own error said. */
export function Problem({ problem }: { readonly problem: ComponentProblem }) {
  const { line, details } = problem;
  return (
    <li className="[overflow-wrap:anywhere] select-text">
      {line === undefined ? null : (
        <span className="block text-xs text-muted-foreground">
          {t("componentImport.line", { line })}
        </span>
      )}
      {problemWords(problem)}
      {details === undefined ? null : (
        <span className="block text-xs text-muted-foreground">{saidOf(problem, details)}</span>
      )}
    </li>
  );
}

/** What a check found, in a list that scrolls by itself, so what's round it stays in view. */
export function Problems({
  problems,
  losing,
  label,
}: {
  readonly problems: readonly ComponentProblem[];
  /** What a replacement takes with it, said first. */
  readonly losing?: string | undefined;
  /** The id of the words that name the list. */
  readonly label: string;
}) {
  return (
    <section
      aria-labelledby={label}
      // It takes the focus, so the keyboard can scroll it (axe).
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls
      tabIndex={0}
      className="min-h-16 shrink overflow-y-auto rounded-md border border-border bg-panel p-2 outline-none focus-visible:focus-ring"
    >
      <ul className="m-0 list-none space-y-2 p-0 text-sm">
        {losing === undefined ? null : (
          <li className="[overflow-wrap:anywhere] select-text">{losing}</li>
        )}
        {problems.map((problem) => (
          <Problem key={problemText(problem)} problem={problem} />
        ))}
      </ul>
    </section>
  );
}
