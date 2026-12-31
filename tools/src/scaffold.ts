// Editor scaffolds (2.20, B7), beside 2.19's `pnpm new-component`: an area of the editor, a panel,
// commands, a kind of field or an IPC domain, with its strings, story and test, registered where
// the app finds it, and an area or panel with a help page and a **?** topic. What it writes passes
// `pnpm check` as it is; then fill it in (docs/extending.md).
//
// Usage:
//   pnpm scaffold area <Name> [--window]
//   pnpm scaffold panel <Name> [--area <folder>] [--window]
//   pnpm scaffold commands <Name> [--area <folder>] [--window]
//   pnpm scaffold field-kind <Name>
//   pnpm scaffold ipc-domain <Name> --site | --app "<why its calls needn't name the open site>"
//
//   <Name>    PascalCase: Bookings, OpeningTimes. An IPC domain's is one word (Calendar).
//   --area    the renderer folder the panel or commands go in (bookings); made if it isn't there.
//             Without it, the name's own folder: `panel Notes` goes in notes/
//   --window  registered by the window (WINDOW_AREAS), after the shell's own commands, rather than
//             around the canvas (EDITOR_AREAS): see renderer/areas.ts
//   --site    an IPC domain whose calls read or change the open site: each names the opening first
//   --app     one whose calls don't, and why, as ipc-sessions.test.ts lists every channel (#979)
//
// Each kind's plan is in scaffold/ (#1985): what they share in scaffold/plan.ts (the plan, the
// strings, areas and help pages), and area.ts, panel.ts, commands.ts, field-kind.ts and
// ipc-domain.ts. This file has no relative imports so Node can run it directly with type
// stripping: it imports them as `@webforge/tools/scaffold/<kind>`.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { optionIn } from "@webforge/tools/lib/args";
import { namesOf } from "@webforge/tools/lib/names";
import { formatWritten, runPnpm } from "@webforge/tools/lib/run";
import { areaPlanFor } from "@webforge/tools/scaffold/area";
import { commandsPlanFor } from "@webforge/tools/scaffold/commands";
import { fieldKindPlanFor } from "@webforge/tools/scaffold/field-kind";
import { type IpcReach, ipcDomainPlanFor } from "@webforge/tools/scaffold/ipc-domain";
import { panelPlanFor } from "@webforge/tools/scaffold/panel";
import { folderProblem, type Plan, type Scope, touchesHelp } from "@webforge/tools/scaffold/plan";

/** What can be scaffolded. */
export type What = "area" | "panel" | "commands" | "field-kind" | "ipc-domain";

const WHATS: readonly What[] = ["area", "panel", "commands", "field-kind", "ipc-domain"];

/** What scaffold names: in its refusal of a name that isn't PascalCase. */
const NAME = { what: "a name", example: "OpeningTimes" } as const;

/** The plan for scaffolding `what` called `name` in the repository at `root`. */
export function planFor(
  what: What,
  name: string,
  {
    root = ".",
    folder,
    scope = "editor",
    reach,
    today = new Date().toISOString().slice(0, 10),
  }: { root?: string; folder?: string; scope?: Scope; reach?: IpcReach; today?: string } = {},
): Plan {
  const names = namesOf(name, NAME);
  if (typeof names === "string") throw new Error(names);
  // Without --area, the name's own folder: `panel Notes` makes the notes area.
  const area = () => {
    const chosen = folder ?? names.file;
    const problem = folderProblem(chosen);
    if (problem !== undefined) throw new Error(problem);
    return chosen;
  };
  switch (what) {
    case "area":
      return areaPlanFor(root, names, scope, today);
    case "panel":
      return panelPlanFor(root, names, area(), scope, today);
    case "commands":
      return commandsPlanFor(root, names, area(), scope);
    case "field-kind":
      return fieldKindPlanFor(root, names);
    case "ipc-domain":
      return ipcDomainPlanFor(root, names, reach);
  }
}

/** What {@link scaffold} runs once the files are written; `false` skips one. */
export type ScaffoldSteps = {
  /** Formats `files`; whether it could. */
  readonly format: ((files: readonly string[], root: string) => boolean) | false;
  /** Brings the help pages' index up to date (`pnpm help-index`, #3004); whether it could. */
  readonly helpIndex: ((root: string) => boolean) | false;
};

const STEPS: ScaffoldSteps = {
  format: formatWritten,
  helpIndex: (root) => runPnpm(["help-index"], root),
};

/** What {@link scaffold} did: the files it wrote or changed, and whether each step after worked. */
export type ScaffoldResult = {
  readonly written: string[];
  readonly changed: string[];
  readonly formatted: boolean;
  readonly helpIndexed: boolean;
  readonly next: readonly string[];
};

/**
 * Carries out `plan` in the repository at `root`, then formats what it wrote and changed as the
 * repository formats its files, and brings the help pages' index up to date if it touched them
 * (`steps`). Everything is worked out before anything is written, so a refusal leaves nothing
 * behind.
 */
export function scaffold(
  plan: Plan,
  root = ".",
  steps: Partial<ScaffoldSteps> = {},
): ScaffoldResult {
  const { format, helpIndex } = { ...STEPS, ...steps };
  for (const path of Object.keys(plan.files)) {
    if (existsSync(join(root, path))) throw new Error(`${path} exists already: pick another name`);
  }
  const changed = applyEdits(plan, root);
  const files = { ...plan.files, ...changed };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const all = Object.keys(files);
  const helpIndexed = !touchesHelp(all) || (helpIndex !== false && helpIndex(root));
  return {
    written: Object.keys(plan.files),
    changed: Object.keys(changed).filter((path) => !(path in plan.files)),
    formatted: format !== false && format(all, root),
    helpIndexed,
    next: plan.next,
  };
}

/**
 * The files `plan` changes in the repository at `root`, as they would be: nothing is written. Throws,
 * naming the file, when an edit can't find its place.
 */
export function applyEdits(plan: Plan, root = "."): Record<string, string> {
  const changed: Record<string, string> = {};
  for (const [path, edits] of Object.entries(plan.edits)) {
    let text = plan.files[path] ?? readFileSync(join(root, path), "utf8");
    for (const edit of edits) {
      try {
        text = edit(text);
      } catch (error) {
        throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    changed[path] = text;
  }
  return changed;
}

/**
 * The plan the command's arguments ask for (`args`: what, its name and options) in the repository
 * at `root`. Throws, saying why, for arguments it can't plan.
 */
export function planOfArgs(args: readonly string[], root = "."): Plan {
  const [what, name] = args;
  if (!WHATS.includes(what as What) || name === undefined || name.startsWith("--")) {
    // Without its last line break: the command adds one, as to every refusal.
    throw new Error(USAGE.trimEnd());
  }
  const folder = optionIn(args, "--area");
  const why = optionIn(args, "--app");
  const reach: IpcReach | undefined = args.includes("--site")
    ? { site: true }
    : why === undefined
      ? undefined
      : { site: false, reason: why };
  return planFor(what as What, name, {
    root,
    ...(folder === undefined ? {} : { folder }),
    ...(reach === undefined ? {} : { reach }),
    scope: args.includes("--window") ? "window" : "editor",
  });
}

const USAGE = [
  "Usage:",
  "  pnpm scaffold area <Name> [--window]",
  "  pnpm scaffold panel <Name> [--area <folder>] [--window]",
  "  pnpm scaffold commands <Name> [--area <folder>] [--window]",
  "  pnpm scaffold field-kind <Name>",
  '  pnpm scaffold ipc-domain <Name> --site | --app "<why its calls needn\'t name the open site>"',
  "",
].join("\n");

/** The command: scaffolds what `args` say, setting the exit code when it fails. */
export function main(
  args: readonly string[] = process.argv.slice(2),
  {
    root = ".",
    steps = {},
  }: { readonly root?: string; readonly steps?: Partial<ScaffoldSteps> } = {},
): void {
  try {
    const plan = planOfArgs(args, root);
    const result = scaffold(plan, root, steps);
    for (const path of result.written) process.stdout.write(`wrote ${path}\n`);
    for (const path of result.changed) process.stdout.write(`changed ${path}\n`);
    process.stdout.write(`Next: ${result.next.join(" ")} Then pnpm check:quick.\n`);
    if (!result.helpIndexed) {
      process.stderr.write("the help index failed: run pnpm help-index\n");
      process.exitCode = 1;
    }
    if (!result.formatted) {
      process.stderr.write("formatting failed: run pnpm format\n");
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main();
}
