/** Each job of a workflow file's text, by name: from its name's line to the next job's. */
export function ciJobs(workflow: string): ReadonlyMap<string, string> {
  const start = workflow.indexOf("\njobs:\n");
  if (start === -1) throw new Error("The workflow has no jobs");
  const jobs = workflow.slice(start).split(/\n(?= {2}[\w-]+:[^\S\n]*(?:#.*)?\n)/);
  return new Map(jobs.slice(1).map((job) => [job.trimStart().split(":", 1)[0] ?? "", job]));
}

/** The jobs a job's text says it needs: `needs: a`, `needs: [a, b]`, or that list over lines. */
export function needsOf(job: string | undefined): string[] {
  const found = /\n {4}needs:\s*(?:\[([^\]]*)\]|([\w-]+))/.exec(job ?? "");
  return (found?.[1] ?? found?.[2] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
}
