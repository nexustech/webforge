import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { commitSha, type Gh, gh } from "@webforge/tools/lib/gh";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

// A pull request's screenshots, put up where its description can show them but no clone carries
// them (#2142). Each PR's go in a commit of their own under `refs/pr-screenshots/<PR number>`, a
// ref outside `refs/heads/`, which `git clone` and `git fetch` never read (just as they never read
// `refs/pull/<n>/head`). The description links each file by that commit's SHA, so GitHub shows it
// inline and the link never moves. Until 8 Dec 2026 they were committed under
// `docs/pr-screenshots/`, which grew every clone by about 25 MB a week.
//
// The commit is made with git's plumbing and an index of its own, so the working tree, the index
// and the branch checked out are never touched. A second call for the same PR adds to its commit
// (a file of the same name is replaced). It never force-pushes: if another push to the same ref
// lands first, it builds again on that once, then stops.
//
// Usage:
//   pnpm pr-shots <PR number> <file>…
//     pushes the files (PNG, JPEG or WebP) and prints the Markdown to paste in the description
//   git push origin :refs/pr-screenshots/<PR number>
//     deletes a PR's screenshots, if ever needed

/** Where each pull request's screenshots go: `<SHOTS_REF>/<PR number>`. */
export const SHOTS_REF = "refs/pr-screenshots";

/** The kinds of file a description can show. */
const IMAGE = /^\.(png|jpe?g|webp)$/i;

/** Runs git with `args` (and `env` over the process's), giving what it printed; throws if it fails. */
export type Git = (args: readonly string[], env?: Readonly<Record<string, string>>) => string;

/** What {@link publish} works with: the real ones, or a test's. */
export interface Io {
  git: Git;
  gh: Gh;
  /** A path for the commit's own index, in a folder that `dispose` removes. */
  indexFile: () => { path: string; dispose: () => void };
}

/** A request to put up screenshots: the PR and its files, each by absolute path and name. */
export interface Request {
  pr: number;
  files: { path: string; name: string }[];
}

/** Reads `pr-shots`'s arguments, the files resolved from `cwd`; a string says what's wrong. */
export function parseArgs(
  args: readonly string[],
  cwd: string,
  exists: (path: string) => boolean,
): Request | string {
  const [number, ...paths] = args;
  if (number === undefined || !/^[1-9]\d*$/.test(number) || paths.length === 0)
    return "Usage: pnpm pr-shots <PR number> <file>…";
  const files: Request["files"] = [];
  for (const given of paths) {
    const path = resolve(cwd, given);
    const name = basename(path);
    if (!IMAGE.test(extname(name))) return `${given} isn't a PNG, JPEG or WebP file.`;
    if (!exists(path)) return `${given} doesn't exist.`;
    if (files.some((file) => file.name === name))
      return `Two files are named ${name}: each needs a name of its own.`;
    files.push({ path, name });
  }
  return { pr: Number(number), files };
}

/** A repository as gh names it: `owner/name`. */
const REPO = z.string().regex(/^[\w.-]+\/[\w.-]+$/);

/** `name` as a Markdown link's path takes it: encoded, parentheses too. */
function inLink(name: string): string {
  return encodeURIComponent(name).replace(/\(/g, "%28").replace(/\)/g, "%29");
}

/** The commit `ref` points at on `origin`, or undefined when there's no such ref. */
function remoteCommit(git: Git, ref: string): string | undefined {
  const line = git(["ls-remote", "origin", ref]).split("\n")[0]?.trim() ?? "";
  return line === "" ? undefined : commitSha.parse(line.split(/\s+/)[0]);
}

/** A commit of `parent`'s files (if any) and `files` under `<pr>/`, made in its own index. */
function buildCommit(io: Io, request: Request, parent: string | undefined): string {
  const index = io.indexFile();
  try {
    const env = { GIT_INDEX_FILE: index.path };
    if (parent === undefined) io.git(["read-tree", "--empty"], env);
    else {
      io.git(["fetch", "--no-tags", "origin", `${SHOTS_REF}/${request.pr}`]);
      io.git(["read-tree", parent], env);
    }
    for (const file of request.files) {
      const blob = io.git(["hash-object", "-w", "--", file.path]).trim();
      io.git(
        ["update-index", "--add", "--cacheinfo", `100644,${blob},${request.pr}/${file.name}`],
        env,
      );
    }
    const tree = io.git(["write-tree"], env).trim();
    const message = `Screenshots for pull request ${request.pr}`;
    return commitSha.parse(
      io
        .git(["commit-tree", tree, ...(parent === undefined ? [] : ["-p", parent]), "-m", message])
        .trim(),
    );
  } finally {
    index.dispose();
  }
}

/**
 * Pushes `request`'s files to `refs/pr-screenshots/<pr>` and gives the Markdown that shows them,
 * one image a line, each linked by the new commit's SHA.
 */
export function publish(io: Io, request: Request): string {
  const ref = `${SHOTS_REF}/${request.pr}`;
  // Read first, so a push is never left without the links that show it. The repository is
  // origin's, where the push goes, not gh's default, which can differ in a fork.
  const origin = io.git(["remote", "get-url", "origin"]).trim();
  const repo = REPO.parse(
    io.gh(["repo", "view", origin, "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim(),
  );
  let parent = remoteCommit(io.git, ref);
  let commit = buildCommit(io, request, parent);
  try {
    io.git(["push", "origin", `${commit}:${ref}`]);
  } catch (error) {
    // Another push to the same ref first: build again on top of it, once. Anything else (no
    // network, the secret scan) stops here as it is.
    const now = remoteCommit(io.git, ref);
    if (now === parent) throw error;
    parent = now;
    commit = buildCommit(io, request, parent);
    io.git(["push", "origin", `${commit}:${ref}`]);
  }
  return request.files
    .map(
      (file) =>
        // Brackets would end the image's text early, and a parenthesis its link.
        `![${file.name.replace(/[[\]]/g, "")}](https://github.com/${repo}/blob/${commit}/${request.pr}/${inLink(file.name)}?raw=true)`,
    )
    .join("\n");
}

/** {@link Git} on the real `git`, never through a shell. */
const git: Git = (args, env) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, ...env },
  });

if (import.meta.main) {
  try {
    // pnpm runs scripts from the repository's root: the files are named from where it was typed.
    const request = parseArgs(
      process.argv.slice(2),
      process.env.INIT_CWD ?? process.cwd(),
      existsSync,
    );
    if (typeof request === "string") {
      console.error(request);
      process.exitCode = 1;
    } else {
      const markdown = publish(
        {
          git,
          gh,
          indexFile: () => {
            const folder = mkdtempSync(join(tmpdir(), "pr-shots-"));
            return {
              path: join(folder, "index"),
              dispose: () => rmSync(folder, { recursive: true, force: true }),
            };
          },
        },
        request,
      );
      console.log(
        `Pushed to ${SHOTS_REF}/${request.pr}. Paste this in the description:\n\n${markdown}`,
      );
    }
  } catch (error) {
    console.error(`pr-shots: ${messageOf(error)}`);
    process.exitCode = 1;
  }
}
