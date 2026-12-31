/** Each job of a workflow file's text, by name: from its name's line to the next job's. */
export function ciJobs(workflow: string): ReadonlyMap<string, string> {
  const start = workflow.indexOf("\njobs:\n");
  if (start === -1) throw new Error("The workflow has no jobs");
  const jobs = workflow.slice(start).split(/\n(?= {2}[\w-]+:[^\S\n]*(?:#.*)?\n)/);
  return new Map(jobs.slice(1).map((job) => [job.trimStart().split(":", 1)[0] ?? "", job]));
}

/** The jobs a job's text says it needs: `needs: a`, `needs: [a, b]`, or that list over lines. */
export function needsOf(job: string | undefined): string[] {
  const found = /\n {4}needs:\s*(\[[^\]]*\]|[\w-]+)/.exec(job ?? "");
  return found?.[1]?.match(/[\w-]+/g) ?? [];
}

/** The step called `name` in a job's text, from its name to the next step; "" without one. */
export function stepOf(job: string | undefined, name: string): string {
  const steps = (job ?? "").split("\n      - name: ");
  return steps.find((step) => step.startsWith(`${name}\n`)) ?? "";
}

/** The script a step's text runs (`run: |`), as bash gets it. */
export function scriptOf(step: string): string {
  const lines = (step.split("        run: |\n")[1] ?? "").split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  const own = end === -1 ? lines : lines.slice(0, end);
  return own.map((line) => line.slice(10)).join("\n");
}

/** The paths a line `name='…'` of ci.yml's `changes` job matches, by grep's extended rules. */
export function pathsRule(workflow: string, name: string): RegExp {
  const found = new RegExp(`^\\s*${name}='([^']+)'$`, "m").exec(workflow);
  if (found?.[1] === undefined) throw new Error(`ci.yml has no ${name} line`);
  // Nothing JavaScript reads differently: groups, alternation, escapes and anchors.
  return new RegExp(found[1]);
}
