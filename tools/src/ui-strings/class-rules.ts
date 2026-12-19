// `--class-rules <folder>` (repeatable) has `pnpm ui-strings` check the class names its .ts and
// .tsx files give elements against `CLASS_RULES` (#1734): one focus style, and no focus hidden
// with nothing in its place.

import { checkFolders as checkEach } from "@webforge/tools/lib/files";
import {
  type AstNode,
  classText,
  isNode,
  parsed,
  stringsIn,
  walkAll,
} from "@webforge/tools/ui-strings/syntax";

/**
 * A rule on the class names one element takes (#1734): a class it may have only with another
 * beside it, or not at all. The classes of one element are those of one `cn(…)`, `cva(…)` or
 * `clsx(…)` call, or of one string outside such a call, as a `className="…"`. A class is matched
 * with its variants (`focus-visible:`, `group-focus-visible:`…) taken off; `variants`, when given,
 * says which of them the rule is about.
 */
export type ClassRule = {
  readonly name: string;
  /** The class the rule is about, without its variants. */
  readonly match: RegExp;
  /** The variants it is about, when only some: any of them. */
  readonly variants?: RegExp;
  /** A class, without its variants, that must be beside it; with none, it is never allowed. */
  readonly needs?: RegExp;
  /** What is wrong, and what to do instead. */
  readonly message: string;
  /**
   * The comment that lets one element through, on its line or the two above it, with its reason
   * after it: `// focus: shown by the item's highlight`. Each one let through is listed.
   */
  readonly escape?: string;
};

/** The class name rules (UI rules §8.4, #1734). #1741 adds its rows here. */
export const CLASS_RULES: readonly ClassRule[] = [
  {
    name: "focus hidden",
    match: /^outline-(?:none|hidden)$/,
    needs: /^focus-ring(?:-inset)?$/,
    message:
      "hides the keyboard's focus with nothing in its place: add `focus-visible:focus-ring` (or `focus-ring-inset`), or say what shows it with `// focus: shown by <what>`",
    escape: "focus: shown by",
  },
  {
    name: "second focus style",
    match: /^-?(?:ring|outline)(?:-(?!none$|hidden$)|$)/,
    variants: /^(?:(?:group-|peer-)?focus(?:-visible|-within)?|has-\[[^\]]*:focus(?:-visible)?\])$/,
    message: "is a second focus style: use `focus-visible:focus-ring` (or `focus-ring-inset`)",
  },
];

/** A broken class name rule, or (with `escaped`) one let through by its comment. */
export type ClassRuleViolation = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  /** The class that breaks it. */
  readonly className: string;
  readonly message: string;
  /** The reason its comment gives, when it was let through. */
  readonly escaped?: string;
};

const CLASS_LIST_CALLS: ReadonlySet<string> = new Set(["cn", "cva", "clsx"]);

/** A class name's variants and the class itself: `group-focus-visible:ring-2` → […, `ring-2`]. */
function variantsOf(className: string): { variants: string[]; base: string } {
  // Split at the colons outside brackets: `has-[:focus-visible]:outline-2` has one variant.
  const variants: string[] = [];
  let depth = 0;
  let part = "";
  for (const char of className) {
    if (char === "[") depth += 1;
    else if (char === "]") depth -= 1;
    if (char === ":" && depth === 0) {
      variants.push(part);
      part = "";
    } else {
      part += char;
    }
  }
  return { variants, base: part };
}

/**
 * Checks the classes of each element in one .ts or .tsx source file against `rules`. `file` is
 * used for reporting only. Elements let through by a rule's comment come back with `escaped` set.
 */
export function findClassRuleViolations(
  source: string,
  file: string,
  rules: readonly ClassRule[] = CLASS_RULES,
): ClassRuleViolation[] {
  const { ast, lineAt } = parsed(source, file.endsWith(".tsx"));
  const lines = source.split("\n");
  const listed = new Set<AstNode>();
  const lists: AstNode[][] = [];
  for (const node of walkAll(ast)) {
    if (
      node.type === "CallExpression" &&
      isNode(node.callee) &&
      node.callee.type === "Identifier" &&
      typeof node.callee.value === "string" &&
      CLASS_LIST_CALLS.has(node.callee.value)
    ) {
      const strings = stringsIn(node.arguments).filter((each) => !listed.has(each));
      for (const each of strings) listed.add(each);
      lists.push(strings);
    }
  }
  // A template literal outside those calls is one element's classes, as a string is.
  for (const node of walkAll(ast)) {
    if (node.type !== "TemplateLiteral") continue;
    const parts = stringsIn(node.quasis).filter((each) => !listed.has(each));
    for (const each of parts) listed.add(each);
    if (parts.length > 0) lists.push(parts);
  }
  for (const node of walkAll(ast)) {
    if (node.type === "StringLiteral" && !listed.has(node)) lists.push([node]);
  }

  const violations: ClassRuleViolation[] = [];
  for (const list of lists) {
    const classes = list.flatMap((node) =>
      (classText(node) ?? "")
        .split(/\s+/)
        .filter((name) => name !== "")
        .map((name) => ({ name, node })),
    );
    for (const rule of rules) {
      const { needs, variants: about, escape: escapeWord } = rule;
      for (const { name, node } of classes) {
        const { variants, base } = variantsOf(name);
        if (!rule.match.test(base)) continue;
        if (about !== undefined && !variants.some((each) => about.test(each))) continue;
        if (needs !== undefined && classes.some((each) => needs.test(variantsOf(each.name).base))) {
          continue;
        }
        const line = lineAt(node.span);
        const around = lines.slice(Math.max(0, line - 3), line).join("\n");
        const reason =
          escapeWord === undefined
            ? undefined
            : new RegExp(`(?://|/\\*)[ \\t]*${escapeWord}[ \\t]+([^*\\n]+)`)
                .exec(around)?.[1]
                ?.trim();
        violations.push({
          file,
          line,
          rule: rule.name,
          className: name,
          message: rule.message,
          ...(reason === undefined ? {} : { escaped: reason }),
        });
      }
    }
  }
  return violations.toSorted((a, b) => a.line - b.line);
}

/** Whether a file's class names are checked: sources, not their tests or stories. */
export function isClassCheckedFile(path: string): boolean {
  return /\.tsx?$/.test(path) && !/\.(test|stories)\.tsx?$/.test(path) && !path.endsWith(".d.ts");
}

/** Checks every file under `folders` against {@link CLASS_RULES}. Paths are relative to `root`. */
export function checkClassFolders(folders: readonly string[], root: string): ClassRuleViolation[] {
  return checkEach(folders, root, isClassCheckedFile, findClassRuleViolations);
}

/** One line per broken rule, for the terminal. */
export function formatClassRuleViolations(violations: readonly ClassRuleViolation[]): string {
  return [
    `Found ${violations.length} class name(s) against the rules (UI rules §8.4, #1734):`,
    ...violations.map(
      (violation) =>
        `  ${violation.file}:${violation.line}  ${violation.className} ${violation.message}`,
    ),
  ].join("\n");
}
