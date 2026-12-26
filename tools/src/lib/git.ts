import { execFileSync } from "node:child_process";
import { commitSha } from "@webforge/tools/lib/gh";

// git as the scripts call it (#2951), beside `gh.ts`. Imported as `@webforge/tools/lib/git`.

/** Runs git with `args` (and `env` over the process's), giving what it printed; throws if it fails. */
export type Git = (args: readonly string[], env?: Readonly<Record<string, string>>) => string;

/** {@link Git} on the real `git`, never through a shell. */
export const git: Git = (args, env) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, ...env },
  });

/** The commit `ref` points at on `origin`, asked of `origin`, or undefined when there's no such ref. */
export function remoteCommit(git: Git, ref: string): string | undefined {
  const line = git(["ls-remote", "origin", ref]).split("\n")[0]?.trim() ?? "";
  return line === "" ? undefined : commitSha.parse(line.split(/\s+/)[0]);
}
