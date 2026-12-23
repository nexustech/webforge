// What the checks of the string catalogue in `pnpm ui-strings` share: its files, its messages and
// the reasons in the comments above them.

import { resolve } from "node:path";
import { listFiles } from "@webforge/tools/lib/files";
import { isNode, literalTexts, parsed, walk } from "@webforge/tools/ui-strings/syntax";

/** The catalogue's messages in one file of it: each property's key, text and line. */
export function messagesIn(source: string): { key: string; text: string; line: number }[] {
  const { ast, lineAt } = parsed(source, false);
  return [...walk(ast)].flatMap((node) => {
    if (node.type !== "KeyValueProperty" || !isNode(node.key)) return [];
    const { key } = node;
    if (key.type !== "StringLiteral" || typeof key.value !== "string") return [];
    const name = key.value;
    return literalTexts(node.value).map((text) => ({ key: name, text, line: lineAt(key.span) }));
  });
}

/** Whether a file is one of the string catalogue's: its messages, not their tests. */
export function isCatalogueFile(name: string): boolean {
  return name.endsWith(".ts") && !name.endsWith(".test.ts");
}

/**
 * The string catalogue's files under `folder` but its own `main.ts`, which `pnpm main-strings`
 * copies from the others.
 */
export function catalogueFilesButMain(folder: string): string[] {
  const main = resolve(folder, "main.ts");
  return listFiles(folder, isCatalogueFile).filter((path) => resolve(path) !== main);
}

/** Text a site's visitors read, in its own catalogues, with each language's own quotation marks. */
export const VISITOR_TEXT = "siteText.";

/**
 * A comment that lets a line through, by `word` and its reason (the first group): `// word <reason>`,
 * or a block comment in JSX that starts the same way.
 */
export function escapeComment(word: string): RegExp {
  return new RegExp(`(?://|/\\*)[ \\t]*${word}[ \\t]+([^*\\n]+)`);
}

/**
 * The reason of the first `word` comment ({@link escapeComment}) on line `line` (1-based) of
 * `lines`, or on one of the two above it.
 */
export function reasonNear(
  lines: readonly string[],
  line: number,
  word: string,
): string | undefined {
  return escapeComment(word)
    .exec(lines.slice(Math.max(0, line - 3), line).join("\n"))?.[1]
    ?.trim();
}

/**
 * The reason in the comments just above line `line` (1-based) of `lines` that `comment` matches
 * (its first group), if one of them does: `// words: <reason>`, `// names: <reason>`.
 */
export function reasonAbove(
  lines: readonly string[],
  line: number,
  comment: RegExp,
): string | undefined {
  for (let index = line - 2; index >= 0; index -= 1) {
    const text = lines[index] ?? "";
    if (!/^\s*\/\//.test(text)) return undefined;
    const reason = comment.exec(text)?.[1];
    if (reason !== undefined) return reason.trim();
  }
  return undefined;
}
