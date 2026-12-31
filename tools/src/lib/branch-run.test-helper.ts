import { counted } from "@webforge/tools/lib/ci-runs";

// A git and a GitHub for the tests of the commands that start ci.yml for a branch and wait for it
// (`branch-run.ts`): a pushed branch, and run 7, whose jobs have ended at their second look.

/** The commit checked out, and pushed. */
export const COMMIT = "a".repeat(40);

export type FakeJob = { readonly name: string; readonly conclusion: string | null };

/** What the branch and the run are like. */
export type FakeRun = {
  jobs: readonly FakeJob[];
  branch?: string;
  /** What `git status` lists. */
  status?: readonly string[];
  /** HEAD at each time it's asked, the last one repeated. */
  here?: readonly string[];
  /** The branch on GitHub at each time it's asked; "" when it isn't there. */
  pushed?: readonly string[];
  runOf?: string;
  conclusion?: string;
  endless?: boolean;
  log?: string;
  /** What the first reads of the jobs fail with, a try each. */
  jobsFail?: readonly string[];
  /** A command's own calls to GitHub's CLI: what they print, or undefined for one that isn't. */
  answers?: (args: readonly string[]) => string | undefined;
};

export function fakeBranchRun(given: FakeRun) {
  const { here = [COMMIT], pushed = [COMMIT], jobs } = given;
  const calls: string[][] = [];
  const lines: string[] = [];
  const asked = { here: 0, pushed: 0, jobs: 0 };
  const failures = [...(given.jobsFail ?? [])];
  const ended = () => given.endless !== true && asked.jobs > 1;
  let clock = 0;
  const next = (answers: readonly string[], at: number) => answers[at] ?? answers.at(-1) ?? "";
  const io = {
    log: (line: string) => lines.push(line),
    pause: async (ms: number) => {
      clock += ms;
    },
    now: () => clock,
    git: (args: readonly string[]) => {
      switch (args[0]) {
        case "branch":
          return `${given.branch ?? "feat/a"}\n`;
        case "status":
          return (given.status ?? []).map((entry) => `${entry}\0`).join("");
        case "rev-parse":
          return `${next(here, asked.here++)}\n`;
        case "ls-remote": {
          const sha = next(pushed, asked.pushed++);
          if (sha === "offline") throw new Error("Could not resolve host");
          return sha === "" ? "" : `${sha}\trefs/heads/feat/a\n`;
        }
        default:
          throw new Error(`git ${args.join(" ")}`);
      }
    },
    gh: counted(
      async (args) => {
        calls.push([...args]);
        const path = args.find((arg) => arg.startsWith("repos/")) ?? "";
        const own = given.answers?.(args);
        if (own !== undefined) return own;
        if (path.endsWith("/dispatches")) return JSON.stringify({ workflow_run_id: 7 });
        if (path.endsWith("/cancel")) return "";
        if (path.endsWith("/logs")) return given.log ?? "";
        if (path.includes("/jobs?")) {
          const words = failures.shift();
          if (words !== undefined) throw new Error(`Command failed: gh api ${path}\n${words}`);
          asked.jobs++;
          return JSON.stringify(
            jobs.map(({ name, conclusion }, id) => ({
              id,
              name,
              status: ended() ? "completed" : "in_progress",
              conclusion: ended() ? conclusion : null,
              html_url: `https://github.com/o/r/job/${id}`,
            })),
          );
        }
        return JSON.stringify({
          status: ended() ? "completed" : "in_progress",
          conclusion: ended() ? (given.conclusion ?? "success") : null,
          head_sha: given.runOf ?? COMMIT,
          html_url: "https://github.com/o/r/actions/runs/7",
        });
      },
      1000,
      "",
      async () => undefined,
    ),
  };
  const did = (part: string) => calls.filter((args) => args.some((arg) => arg.includes(part)));
  return { io, calls, lines, did };
}
