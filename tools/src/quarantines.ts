// Every quarantined test in the tree (#2473), for the weekly look back's "Still quarantined"
// (docs/weekly-look-back.md): each one's place, kind, issue and age. A flaky test is quarantined
// within 24 hours and fixed or deleted within a week (CLAUDE.md, _Tests_), so one over 7 days is
// marked overdue. Three kinds:
// - **Playwright:** `test.fixme(`, its issue in it or in the comment just above;
// - **Vitest:** `it.skip(`, `test.skip(`, `describe.skip(` or their `skipIf(…)(`, under a comment
//   that starts "Quarantined" and names its issue, as `// Quarantined on Windows (#2324): …`. A
//   skip without one is a platform's or a test's own, not a quarantine;
// - **Screenshots:** the entries of `QUARANTINED_SCREENSHOTS` in `e2e/visual/stories.spec.ts`.
// It also names two faults: a "Quarantined" comment with no skip after it, and a quarantine whose
// issue is closed, or names none.
//
// Usage (the root "quarantines" script):
//   pnpm quarantines [--today <YYYY-MM-DD>]
// It reads the tree's test files, `git blame` for the day each quarantine's line was added, and
// GitHub's CLI (`gh`) for each issue's state. It prints Markdown that can go in the look back as it
// is, and exits 0: whether CI should fail an overdue one is the owner's to decide.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** A quarantined test or screenshot, where its file has it. */
export type Quarantine = {
  readonly file: string;
  /** Its line, from 1. */
  readonly line: number;
  readonly kind: "playwright" | "vitest" | "screenshot";
  /** The issue it names, if it names one. */
  readonly issue: number | undefined;
};

/** Something wrong with a quarantine, or with what looks like one. */
export type QuarantineFault = {
  readonly file: string;
  readonly line: number;
  readonly why: string;
};

/** How many days after which a quarantine is overdue: fixed or deleted within a week. */
export const OVERDUE_DAYS = 7;

// Each at the start of a line of code, so a string or a comment that quotes one isn't one.
const FIXME = /^\s*(?:await\s+)?test\.fixme\(/;
const SKIP = /^\s*(?:it|test|describe)\.(?:skip\(|skipIf\(.*\)\()/;
const QUARANTINED = /^\s*\/\/\s*Quarantined\b/;
const ISSUE = /#(\d+)/;

/** The `//` comment lines just above line `index` (0-based), nearest last. */
function commentAbove(lines: readonly string[], index: number): string[] {
  const comment: string[] = [];
  for (let at = index - 1; at >= 0 && /^\s*\/\//.test(lines[at] ?? ""); at--) {
    comment.unshift(lines[at] ?? "");
  }
  return comment;
}

/** The issue a line or the comment just above it names, the nearest first. */
function issueOf(line: string, comment: readonly string[]): number | undefined {
  for (const text of [line, ...[...comment].reverse()]) {
    const found = ISSUE.exec(text)?.[1];
    if (found !== undefined) return Number(found);
  }
  return undefined;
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
    const comment = commentAbove(lines, index);
    const quarantinedAbove = comment.some((each) => QUARANTINED.test(each));
    const at = { file, line: index + 1 };
    if (FIXME.test(line)) {
      quarantines.push({ ...at, kind: "playwright", issue: issueOf(line, comment) });
    } else if (SKIP.test(line) && quarantinedAbove) {
      quarantines.push({ ...at, kind: "vitest", issue: issueOf(line, comment) });
    } else if (QUARANTINED.test(line) && !QUARANTINED.test(lines[index - 1] ?? "")) {
      // The comment's first line: the code after the comment must skip something.
      let next = index + 1;
      while (next < lines.length && /^\s*\/\//.test(lines[next] ?? "")) next++;
      const after = lines[next] ?? "";
      if (!FIXME.test(after) && !SKIP.test(after)) {
        faults.push({ ...at, why: "a “Quarantined” comment with no skip after it" });
      }
    }
  });
  const declared = /^const QUARANTINED_SCREENSHOTS\b/m.exec(text)?.index ?? -1;
  if (declared !== -1) {
    const start = text.indexOf("new Map(", declared);
    const end = start === -1 ? -1 : text.indexOf(");", start);
    if (start !== -1 && end !== -1) {
      for (const entry of text.slice(start, end).matchAll(/\[\s*"([^"]+)",\s*(\d+)\s*\]/g)) {
        const line = text.slice(0, start + (entry.index ?? 0)).split(/\r?\n/).length;
        quarantines.push({ file, line, kind: "screenshot", issue: Number(entry[2]) });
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

/** A quarantine with the day its line was added, and its issue's state. */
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
  const all = [
    ...faults,
    ...found
      .filter((each) => each.state === "closed")
      .map((each) => ({
        file: each.file,
        line: each.line,
        why: `its issue, #${each.issue}, is closed`,
      })),
  ];
  if (all.length > 0) {
    out.push("", "**To look at:**");
    for (const fault of all) out.push(`- \`${fault.file}:${fault.line}\`: ${fault.why}.`);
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

if (import.meta.main) {
  const { values } = parseArgs({ options: { today: { type: "string" } } });
  const today = values.today ?? new Date().toISOString().slice(0, 10);
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
  const files = (run(root, "git", ["ls-files", "*.test.ts", "*.test.tsx", "*.spec.ts"]) ?? "")
    .split("\n")
    .filter((file) => file !== "");
  const quarantines: Quarantine[] = [];
  const faults: QuarantineFault[] = [];
  for (const file of files) {
    const found = quarantinesIn(file, readFileSync(join(root, file), "utf8"));
    quarantines.push(...found.quarantines);
    faults.push(...found.faults);
  }
  const states = new Map<number, Dated["state"]>();
  const dated = quarantines.map((each): Dated => {
    const blame = run(root, "git", [
      "blame",
      "--porcelain",
      "-L",
      `${each.line},${each.line}`,
      "--",
      each.file,
    ]);
    const seconds = Number(/^author-time (\d+)$/m.exec(blame ?? "")?.[1] ?? Number.NaN);
    const added = Number.isNaN(seconds)
      ? today
      : new Date(seconds * 1000).toISOString().slice(0, 10);
    if (each.issue !== undefined && !states.has(each.issue)) {
      const state = run(root, "gh", [
        "issue",
        "view",
        String(each.issue),
        "--json",
        "state",
        "--jq",
        ".state",
      ]);
      states.set(
        each.issue,
        state === undefined ? "unknown" : state.trim() === "CLOSED" ? "closed" : "open",
      );
    }
    return {
      ...each,
      added,
      state: each.issue === undefined ? "unknown" : (states.get(each.issue) ?? "unknown"),
    };
  });
  console.log(report(dated, faults, today));
}
