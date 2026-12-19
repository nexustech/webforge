// Fails on JSX text and on literal text in user-facing attributes and props (aria-label, title,
// placeholder, emptyText…), including inside `?:`, `&&`, `??` and template literals, in the .tsx
// files under the given folders. Tests and stories are skipped.

import { checkFolders as checkEach } from "@webforge/tools/lib/files";
import {
  type AstNode,
  attributeName,
  isNode,
  literalTexts,
  parsed,
  type UiStringViolation,
  walk,
} from "@webforge/tools/ui-strings/syntax";

/**
 * Last words of attribute or prop names whose value is shown to (or read out for) people: `title`,
 * `aria-label`, `placeholder`, `alt`, and our own components' props such as `emptyText`,
 * `tooltip` or `ariaLabel`. `textAlign` ends in "align", so it is not one of them.
 */
export const USER_FACING_WORDS: ReadonlySet<string> = new Set([
  "alt",
  "caption",
  "description",
  "heading",
  "hint",
  "label",
  "message",
  "placeholder",
  "roledescription",
  "text",
  "title",
  "tooltip",
  "valuetext",
]);

/** Whether a JSX attribute or prop named `name` holds user-facing text. */
export function isUserFacingAttribute(name: string): boolean {
  if (name.startsWith("data-")) {
    return false;
  }
  const last = name.split(/[-_]|(?=[A-Z])/).at(-1) ?? name;
  return USER_FACING_WORDS.has(last.toLowerCase());
}

/** Text a person would read: anything with a letter in it. Punctuation and symbols alone are fine. */
const READABLE = /\p{L}/u;

/** The literal texts of a JSX attribute value (`"x"` or `{expression}`). */
function attributeTexts(value: unknown): string[] {
  if (isNode(value) && value.type === "JSXExpressionContainer") {
    return literalTexts(value.expression);
  }
  return literalTexts(value);
}

/**
 * Finds hard-coded user-facing strings in one TSX source file. `file` is used for reporting only.
 */
export function findUiStrings(source: string, file: string): UiStringViolation[] {
  const { ast, lineAt } = parsed(source, true);
  const violations: UiStringViolation[] = [];
  const report = (node: AstNode, where: string, text: string) => {
    if (READABLE.test(text)) {
      violations.push({ file, line: lineAt(node.span), where, text: text.trim() });
    }
  };

  for (const node of walk(ast)) {
    if (node.type === "JSXText" && typeof node.value === "string") {
      report(node, "text", node.value);
    } else if (
      (node.type === "JSXElement" || node.type === "JSXFragment") &&
      Array.isArray(node.children)
    ) {
      // {"Literal"} as a child is JSX text in disguise.
      for (const child of node.children) {
        if (isNode(child) && child.type === "JSXExpressionContainer") {
          for (const text of literalTexts(child.expression)) report(child, "text", text);
        }
      }
    } else if (node.type === "JSXAttribute") {
      const name = attributeName(node.name);
      if (name !== null && isUserFacingAttribute(name)) {
        for (const text of attributeTexts(node.value)) report(node, name, text);
      }
    }
  }
  return violations.toSorted((a, b) => a.line - b.line);
}

/** Whether a file is checked: component sources, not their tests or stories. */
export function isCheckedFile(path: string): boolean {
  return path.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(path);
}

/** Checks every file under `folders`. Paths in the result are relative to `root`. */
export function checkFolders(folders: readonly string[], root: string): UiStringViolation[] {
  return checkEach(folders, root, isCheckedFile, findUiStrings);
}

/** One line per violation, for the terminal. */
export function formatUiStringViolations(violations: readonly UiStringViolation[]): string {
  const lines = violations.map(
    (violation) =>
      `  ${violation.file}:${violation.line}  ${violation.where}: ${JSON.stringify(violation.text)}`,
  );
  return [
    `Found ${violations.length} hard-coded UI string(s). Add a key to packages/i18n/src/en/ and use t():`,
    ...lines,
  ].join("\n");
}
