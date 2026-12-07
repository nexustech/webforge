import { execFile, execFileSync } from "node:child_process";
import { z } from "zod";

// GitHub's CLI as the scripts call it (#1985): one way, where four scripts each had their own.
// Imported as `@webforge/tools/lib/gh`, the package's own name, as the scripts run as plain `node`.

/** The most a call may print: `ci-openings` reads whole job logs. */
const MAX_OUTPUT = 512 * 1024 * 1024;

/** A commit's full SHA, as GitHub gives it: 40 lower-case hex digits. */
export const commitSha = z.string().regex(/^[0-9a-f]{40}$/);

/** Runs GitHub's CLI with `args` and gives what it printed. */
export type Gh = (args: readonly string[]) => string;

/** {@link Gh}, for a script that runs its calls side by side. */
export type GhAsync = (args: readonly string[]) => Promise<string>;

/** {@link Gh} on the real `gh`, never through a shell; it throws when the command fails. */
export const gh: Gh = (args) =>
  execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: MAX_OUTPUT,
  });

/**
 * {@link gh} with `env` over the process's environment: a call made with another token, say
 * (`{ GH_TOKEN: … }`), as the merge queue re-arms a pull request.
 */
export function ghWith(env: Readonly<Record<string, string>>): Gh {
  return (args) =>
    execFileSync("gh", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: MAX_OUTPUT,
      env: { ...process.env, ...env },
    });
}

/** {@link GhAsync} on the real `gh`, never through a shell; it rejects when the command fails. */
export const ghAsync: GhAsync = (args) =>
  new Promise((done, failed) => {
    execFile("gh", args, { encoding: "utf8", maxBuffer: MAX_OUTPUT }, (error, stdout) =>
      error === null ? done(stdout) : failed(error),
    );
  });
