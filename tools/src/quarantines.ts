// Every quarantined test in the tree (#2473), for the weekly look back's "Still quarantined"
// (docs/weekly-look-back.md): each one's place, kind, issue and age. A flaky test is quarantined
// within 24 hours and fixed or deleted within a week (CLAUDE.md, _Tests_), so one over 7 days is
// marked overdue. Four kinds, each at the start of a line of code, so a string or a comment that
// quotes one isn't one:
// - **Playwright:** `test.fixme(`, `test.describe.fixme(` or `setup.fixme(`, its issue in its
//   arguments (to the call's closing bracket, however it's wrapped), or else in the comment above;
// - **Vitest:** `it.skip(`, `test.skip(`, `describe.skip(`, `test.describe.skip(` or their
//   `skipIf(`, under a comment that starts "Quarantined" and names its issue (a skip of
//   Playwright's in an E2E file the same, labelled Playwright), as
//   `// Quarantined on Windows (#2324): …`. A skip without one is a platform's or a test's own, not
//   a quarantine;
// - **A dialog-fit case left out on a system:** its `when:` (or `when(`) in
//   `e2e/app/dialog-fit/cases.ts`, under such a comment. `KNOWN_FAULTS` aren't counted: they're
//   faults the spec expects, not tests left out;
// - **Screenshots:** the entries of `QUARANTINED_SCREENSHOTS` in `e2e/visual/stories.spec.ts`.
// A quarantine's issue is the one its "Quarantined" comment names, and its age runs from the older
// of that comment and its skip. It also names, to look at: a "Quarantined" comment with no skip
// after it, a quarantine that names no issue, one whose issue is closed, and the issues whose state
// it couldn't read.
//
// Usage (the root "quarantines" script):
//   pnpm quarantines [--today <YYYY-MM-DD>]
// It reads every tracked `.ts` under `e2e/` and every `*.test.ts(x)`, `git blame` for the day each
// quarantine's lines were added, and GitHub's CLI (`gh`) for each issue's state. It prints Markdown
// that can go in the look back as it is, and exits 0: whether CI should fail an overdue one is the
// owner's to decide. It exits 1, saying why, when it can't list the files.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";

/** A quarantined test, dialog-fit case or screenshot, where its file has it. */
export type Quarantine = {
  readonly file: string;
  /** The line of its skip, from 1. */
  readonly line: number;
  readonly kind: "playwright" | "vitest" | "dialog-fit" | "screenshot";
  /** The issue it names, if it names one. */
  readonly issue: number | undefined;
  /** Its lines whose age counts: its skip's, and its "Quarantined" comment's first. */
  readonly since: readonly number[];
};

/** Something wrong with a quarantine, or with what looks like one. */
export type QuarantineFault = {
  readonly file: string;
  readonly line: number;
  readonly why: string;
};

/** How many days after which a quarantine is overdue: fixed or deleted within a week. */
export const OVERDUE_DAYS = 7;

const FIXME = /^\s*(?:await\s+)?(?:test(?:\.describe)?|setup)\.fixme\(/;
const SKIP = /^\s*(?:it|test|describe|test\.describe)\.(?:skip|skipIf)\(/;
const WHEN = /^\s*when\??[:(]/;
const QUARANTINED = /^\s*\/\/\s*Quarantined\b/;
const COMMENT = /^\s*\/\//;
const ISSUE = /#(\d+)/;

/** The first issue `texts` name, in their order. */
function firstIssue(texts: readonly string[]): number | undefined {
  for (const text of texts) {
    const found = ISSUE.exec(text)?.[1];
    if (found !== undefined) return Number(found);
  }
  return undefined;
}

/**
 * The text of the call that opens on line `index`, to its matching closing bracket: brackets inside
 * a string don't count.
 */
function callAt(lines: readonly string[], index: number): string {
  const opening = (lines[index] ?? "").slice((lines[index] ?? "").indexOf("("));
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  for (let at = index; at < lines.length; at++) {
    const part = at === index ? opening : (lines[at] ?? "");
    parts.push(part);
    for (let char = 0; char < part.length; char++) {
      const each = part[char];
      if (quote !== undefined) {
        if (each === "\\") char++;
        else if (each === quote) quote = undefined;
      } else if (each === '"' || each === "'" || each === "`") quote = each;
      else if (each === "(") depth++;
      else if (each === ")" && --depth === 0) return parts.join("\n");
    }
  }
  return parts.join("\n");
}

/** The `//` comment just above line `index` (0-based): its lines, and its "Quarantined" part. */
function commentAbove(lines: readonly string[], index: number) {
  let start = index;
  while (start > 0 && COMMENT.test(lines[start - 1] ?? "")) start--;
  const comment = lines.slice(start, index);
  const at = comment.findIndex((each) => QUARANTINED.test(each));
  return {
    comment,
    /** The "Quarantined" comment's lines from its first, and that line's number, if it has one. */
    quarantined: at === -1 ? undefined : { line: start + at + 1, text: comment.slice(at) },
  };
}

/** The quarantines in `text`, the source of `file`, and what's wrong with any of them. */
export function quarantinesIn(
  file: string,
  text: string,
): { readonly quarantines: Quarantine[]; readonly faults: QuarantineFault[] } {
  const lines = text.split(/\r?\n/);
  const quarantines: Quarantine[] = [];
  const faults: QuarantineFault[] = [];
  lines.forEach((line, index) => {
    const { comment, quarantined } = commentAbove(lines, index);
    const at = { file, line: index + 1 };
    const since = quarantined === undefined ? [at.line] : [at.line, quarantined.line];
    if (FIXME.test(line)) {
      // The "Quarantined" comment's issue first: a title or a body may name another, closed one.
      const issue = firstIssue([
        ...(quarantined?.text ?? []),
        callAt(lines, index),
        ...[...comment].reverse(),
      ]);
      quarantines.push({ ...at, kind: "playwright", issue, since });
    } else if (quarantined !== undefined && (SKIP.test(line) || WHEN.test(line))) {
      // A skip in an E2E file is Playwright's `test.skip`, not Vitest's.
      const kind = WHEN.test(line)
        ? "dialog-fit"
        : file.startsWith("e2e/")
          ? "playwright"
          : "vitest";
      quarantines.push({ ...at, kind, issue: firstIssue(quarantined.text), since });
    } else if (QUARANTINED.test(line) && !QUARANTINED.test(lines[index - 1] ?? "")) {
      // The comment's first line: the code after the comment must skip something.
      let next = index + 1;
      while (next < lines.length && COMMENT.test(lines[next] ?? "")) next++;
      const after = lines[next] ?? "";
      if (!FIXME.test(after) && !SKIP.test(after) && !WHEN.test(after)) {
        faults.push({ ...at, why: "a “Quarantined” comment with no skip after it" });
      }
    }
  });
  const declared = /^const QUARANTINED_SCREENSHOTS\b/m.exec(text)?.index ?? -1;
  if (declared !== -1) {
    const start = text.indexOf("new Map(", declared);
    const end = start === -1 ? -1 : text.indexOf(");", start);
    if (start !== -1 && end !== -1) {
      for (const entry of text.slice(start, end).matchAll(/\[\s*"([^"]+)",\s*(\d+)\s*,?\s*\]/g)) {
        const line = text.slice(0, start + (entry.index ?? 0)).split(/\r?\n/).length;
        quarantines.push({
          file,
          line,
          kind: "screenshot",
          issue: Number(entry[2]),
          since: [line],
        });
      }
    }
  }
  for (const quarantine of quarantines) {
    if (quarantine.issue === undefined) {
      faults.push({ file, line: quarantine.line, why: "a quarantine that names no issue" });
    }
  }
  return { quarantines, faults };
}

/** Whole days from `added` to `today`, both `YYYY-MM-DD`. */
export function ageInDays(added: string, today: string): number {
  return Math.floor((Date.parse(today) - Date.parse(added)) / 86_400_000);
}

/** A quarantine with the day it was added (the older of its lines'), and its issue's state. */
export type Dated = Quarantine & {
  readonly added: string;
  readonly state: "open" | "closed" | "unknown";
};

/** The look back's Markdown for `found`, as of `today`. */
export function report(
  found: readonly Dated[],
  faults: readonly QuarantineFault[],
  today: string,
): string {
  const out = [`## Still quarantined, ${today}`, ""];
  if (found.length === 0) {
    out.push("None.");
  } else {
    out.push("| Where | Kind | Issue | Since | Days |", "| --- | --- | --- | --- | --- |");
    for (const each of found) {
      const days = ageInDays(each.added, today);
      const age = days > OVERDUE_DAYS ? `**${days}, overdue**` : String(days);
      const issue = each.issue === undefined ? "none" : `#${each.issue}`;
      out.push(
        `| \`${each.file}:${each.line}\` | ${each.kind} | ${issue} | ${each.added} | ${age} |`,
      );
    }
  }
  const unread = new Set<number>();
  for (const each of found) {
    if (each.state === "unknown" && each.issue !== undefined) unread.add(each.issue);
  }
  const all = [
    ...faults.map((fault) => `\`${fault.file}:${fault.line}\`: ${fault.why}`),
    ...found
      .filter((each) => each.state === "closed")
      .map((each) => `\`${each.file}:${each.line}\`: its issue, #${each.issue}, is closed`),
    ...[...unread].map(
      (issue) => `#${issue}: its state couldn't be read (\`gh\`), so it may be closed`,
    ),
  ];
  if (all.length > 0) {
    out.push("", "**To look at:**");
    for (const each of all) out.push(`- ${each}.`);
  }
  return out.join("\n");
}

/** Runs `command` in `root` and gives its output, or nothing if it fails. */
function run(root: string, command: string, args: readonly string[]): string | undefined {
  try {
    return execFileSync(command, args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
}

/** What `gh issue view <n> --json state` answers. */
const issueStateSchema = z.object({ state: z.enum(["OPEN", "CLOSED"]) });

/** An issue's state from `gh`'s `answer`: unknown when `gh` failed or answered something else. */
export function stateFrom(answer: string | undefined): Dated["state"] {
  if (answer === undefined) return "unknown";
  try {
    const read = issueStateSchema.safeParse(JSON.parse(answer));
    if (!read.success) return "unknown";
    return read.data.state === "CLOSED" ? "closed" : "open";
  } catch {
    return "unknown";
  }
}

/** The day `line` of `file` was added, by `git blame`, or nothing if it can't tell. */
function addedOn(root: string, file: string, line: number): string | undefined {
  const blame = run(root, "git", ["blame", "--porcelain", "-L", `${line},${line}`, "--", file]);
  const seconds = /^author-time (\d+)$/m.exec(blame ?? "")?.[1];
  return seconds === undefined
    ? undefined
    : new Date(Number(seconds) * 1000).toISOString().slice(0, 10);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { today: { type: "string" } } });
  const today = values.today ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(Date.parse(today))) {
    console.error(`--today takes a day as YYYY-MM-DD, not "${today}".`);
    process.exit(2);
  }
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
  const listed = run(root, "git", ["ls-files", "--", "e2e/*.ts", "*.test.ts", "*.test.tsx"]);
  if (listed === undefined) {
    console.error("Couldn't list the tracked test files (`git ls-files`): no quarantines counted.");
    process.exit(1);
  }
  const quarantines: Quarantine[] = [];
  const faults: QuarantineFault[] = [];
  for (const file of new Set(listed.split("\n").filter((each) => each !== ""))) {
    const found = quarantinesIn(file, readFileSync(join(root, file), "utf8"));
    quarantines.push(...found.quarantines);
    faults.push(...found.faults);
  }
  const states = new Map<number, Dated["state"]>();
  const dated = quarantines.map((each): Dated => {
    const days = each.since.map((line) => addedOn(root, each.file, line) ?? today).sort();
    let state: Dated["state"] = "unknown";
    if (each.issue !== undefined) {
      state =
        states.get(each.issue) ??
        stateFrom(run(root, "gh", ["issue", "view", String(each.issue), "--json", "state"]));
      states.set(each.issue, state);
    }
    return { ...each, added: days[0] ?? today, state };
  });
  console.log(report(dated, faults, today));
}
