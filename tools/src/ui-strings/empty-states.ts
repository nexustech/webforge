// In the .tsx files under the folders it checks, `pnpm ui-strings` also fails on an empty state
// written by hand (#1741): an element of muted text (`text-muted-foreground`) that holds only a
// message whose key says what's missing (`….empty`, `….none`, `….noMatch`, `….noPosts`…), where
// the shared `EmptyState` should be. `// empty state: <reason>` just above lets one through,
// listed on every run.

import { checkFolders as checkEach } from "@webforge/tools/lib/files";
import { isCheckedFile } from "@webforge/tools/ui-strings/hard-coded";
import {
  attributeName,
  classText,
  isNode,
  parsed,
  stringsIn,
  walkAll,
} from "@webforge/tools/ui-strings/syntax";

/**
 * The last part of a message's key that says what's missing, the words of an empty state:
 * `layers.empty`, `aiApps.none`, `add.noMatch`, `blog.noPosts` (#1741).
 */
const EMPTY_KEY = /\.(?:empty|none|no[A-Z][A-Za-z]*)$/;

/** The comment that lets one hand-written empty state through, with its reason. */
const EMPTY_STATE_ESCAPE = /(?:\/\/|\/\*|\{\/\*)[ \t]*empty state:[ \t]+([^*\n]+)/;

/** An empty state written by hand, or (with `escaped`) one let through by its comment. */
export type EmptyStateViolation = {
  readonly file: string;
  readonly line: number;
  /** The key of the message it shows. */
  readonly key: string;
  /** The reason its comment gives, when it was let through. */
  readonly escaped?: string;
};

/** The keys of the `t()` messages `node` shows: a call, or either branch of a `?:`. */
function shownKeys(node: unknown): string[] {
  if (!isNode(node)) return [];
  if (node.type === "ParenthesisExpression") return shownKeys(node.expression);
  if (node.type === "ConditionalExpression") {
    return [...shownKeys(node.consequent), ...shownKeys(node.alternate)];
  }
  if (
    node.type !== "CallExpression" ||
    !isNode(node.callee) ||
    node.callee.type !== "Identifier" ||
    node.callee.value !== "t" ||
    !Array.isArray(node.arguments)
  ) {
    return [];
  }
  const first: unknown = node.arguments[0];
  const key =
    typeof first === "object" && first !== null && "expression" in first ? first.expression : null;
  return isNode(key) && key.type === "StringLiteral" && typeof key.value === "string"
    ? [key.value]
    : [];
}

/**
 * Empty states written by hand in one .tsx source file (#1741): an element of muted text that
 * holds nothing but a message whose key says what's missing, where `EmptyState` should be. Those
 * let through by `// empty state: <reason>` come back with `escaped` set.
 */
export function findEmptyStates(source: string, file: string): EmptyStateViolation[] {
  const { ast, lineAt } = parsed(source, true);
  const lines = source.split("\n");
  const found: EmptyStateViolation[] = [];
  for (const node of walkAll(ast)) {
    if (node.type !== "JSXElement" || !isNode(node.opening)) continue;
    const attributes = Array.isArray(node.opening.attributes) ? node.opening.attributes : [];
    const muted = attributes.some(
      (attribute: unknown) =>
        isNode(attribute) &&
        attribute.type === "JSXAttribute" &&
        attributeName(attribute.name) === "className" &&
        stringsIn(attribute.value).some((each) =>
          (classText(each) ?? "").split(/\s+/).includes("text-muted-foreground"),
        ),
    );
    if (!muted || !Array.isArray(node.children)) continue;
    const content = node.children.filter(
      (child: unknown) =>
        !(isNode(child) && child.type === "JSXText" && String(child.value).trim() === ""),
    );
    const only: unknown = content.length === 1 ? content[0] : null;
    if (!isNode(only) || only.type !== "JSXExpressionContainer") continue;
    const key = shownKeys(only.expression).find((each) => EMPTY_KEY.test(each));
    if (key === undefined) continue;
    const line = lineAt(node.span);
    // On the line directly above, so it can't let a neighbour through too.
    const reason = EMPTY_STATE_ESCAPE.exec(lines[line - 2] ?? "")?.[1]?.trim();
    found.push({ file, line, key, ...(reason === undefined ? {} : { escaped: reason }) });
  }
  return found.toSorted((a, b) => a.line - b.line);
}

/** Checks every .tsx file under `folders` for hand-written empty states. Paths relative to `root`. */
export function checkEmptyStateFolders(
  folders: readonly string[],
  root: string,
): EmptyStateViolation[] {
  return checkEach(folders, root, isCheckedFile, findEmptyStates);
}

/** An empty state let through, by its file (from the root) and its message's key. */
export type PinnedEmptyState = { readonly file: string; readonly key: string };

/**
 * The empty states written by hand that `// empty state: <reason>` lets through, pinned (#2427):
 * a new escape, or one of these going, fails the check until this list is updated in the same PR.
 * So does a folder left with a stray file after its panels moved out. The reasons stay in the
 * source's comments.
 */
export const EMPTY_STATES_LET_THROUGH: readonly PinnedEmptyState[] = [
  { file: "apps/desktop/src/renderer/site/PagesPanel.tsx", key: "blog.noPosts" },
  {
    file: "apps/desktop/src/renderer/site/SearchResultCard.tsx",
    key: "pageSettings.preview.noDescription",
  },
  { file: "apps/desktop/src/renderer/site/ShareCard.tsx", key: "pageSettings.preview.noImage" },
  { file: "apps/desktop/src/renderer/start/QuickStartDialog.tsx", key: "quickStart.noType" },
  { file: "apps/desktop/src/renderer/start/StartScreen.tsx", key: "site.start.noRecent" },
  {
    file: "apps/desktop/src/renderer/theme/studio/StudioOneOffColours.tsx",
    key: "theme.studio.oneOff.none",
  },
  {
    file: "apps/desktop/src/renderer/theme/studio/StudioOwnColours.tsx",
    key: "theme.studio.own.none",
  },
];

/**
 * How the empty states let through in `found` differ from `pinned`: those let through that it
 * doesn't list, and its entries no longer let through. Only entries in `folders` (paths from the
 * root, as `found`'s are) count as gone, so a run over other folders isn't held to them.
 */
export function checkLetThrough(
  found: readonly EmptyStateViolation[],
  folders: readonly string[],
  pinned: readonly PinnedEmptyState[] = EMPTY_STATES_LET_THROUGH,
): { added: EmptyStateViolation[]; gone: PinnedEmptyState[] } {
  const id = (each: PinnedEmptyState) => `${each.file}\0${each.key}`;
  const escaped = found.filter((each) => each.escaped !== undefined);
  const pinnedIds = new Set(pinned.map(id));
  const foundIds = new Set(escaped.map(id));
  const within = (file: string) =>
    folders.some((folder) => file.startsWith(`${folder.replace(/\/+$/, "")}/`));
  return {
    added: escaped.filter((each) => !pinnedIds.has(id(each))),
    gone: pinned
      .filter((each) => within(each.file) && !foundIds.has(id(each)))
      .map((each) => ({ file: each.file, key: each.key })),
  };
}

/** The empty states let through that changed, for the terminal. */
export function formatLetThrough(changed: ReturnType<typeof checkLetThrough>): string {
  return [
    "The empty states let through have changed (#2427). Update EMPTY_STATES_LET_THROUGH in tools/src/ui-strings/empty-states.ts in the same PR, and say why in its description:",
    ...changed.added.map(
      (each) => `  added: ${each.file}:${each.line}  ${each.key}: ${each.escaped ?? ""}`,
    ),
    ...changed.gone.map((each) => `  gone: ${each.file}  ${each.key}`),
  ].join("\n");
}

/** One line per hand-written empty state, for the terminal. */
export function formatEmptyStateViolations(violations: readonly EmptyStateViolation[]): string {
  return [
    `Found ${violations.length} empty state(s) written by hand. Use EmptyState from @webforge/editor-ui, with the next step in its words (UI rules §8.1, #1741), or say why not with \`// empty state: <reason>\`:`,
    ...violations.map((violation) => `  ${violation.file}:${violation.line}  ${violation.key}`),
  ].join("\n");
}
