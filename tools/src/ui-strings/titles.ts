// With `--no-title <folder>` (repeatable), `pnpm ui-strings` also fails on a `title` attribute on
// an element in that folder's .ts and .tsx files, in JSX or set with `setAttribute` (#1011): the
// browser's tooltip is slow, unstyled and never shown on focus, so the editor uses its own (frames
// keep theirs, which names them). `--no-title-property <folder>` also fails on `x.title = …` (not
// `document.title`), for code that writes the canvas frame's elements itself; elsewhere `.title`
// is mostly a page's.

import { checkFolders as checkEach } from "@webforge/tools/lib/files";
import {
  type AstNode,
  attributeName,
  isNode,
  parsed,
  type Span,
  type UiStringViolation,
  walk,
} from "@webforge/tools/ui-strings/syntax";

/** Elements whose `title` isn't a tooltip: it names the frame for screen readers. */
const TITLED_ELEMENTS: ReadonlySet<string> = new Set(["iframe", "frame"]);

/** The tag of a JSX element's opening, when it's an HTML or SVG element (lower case), else null. */
function intrinsicTag(opening: unknown): string | null {
  if (!isNode(opening) || !isNode(opening.name)) return null;
  const name = opening.name;
  return name.type === "Identifier" && typeof name.value === "string" && /^[a-z]/.test(name.value)
    ? name.value
    : null;
}

/** Whether `node` is the string `"title"`, or the name `title`. */
function isTitle(node: unknown): boolean {
  return (
    isNode(node) &&
    (node.type === "Identifier" || node.type === "StringLiteral") &&
    node.value === "title"
  );
}

/** Whether an object literal in `node` has a `title` key, written out or shorthand (`{ title }`). */
function hasTitleKey(node: unknown): boolean {
  return [...walk(node)].some(
    (part) =>
      part.type === "ObjectExpression" &&
      Array.isArray(part.properties) &&
      part.properties.some(
        (property: unknown) =>
          isNode(property) &&
          ((property.type === "Identifier" && isTitle(property)) ||
            (property.type === "KeyValueProperty" && isTitle(property.key))),
      ),
  );
}

/** Whether `node` is a member `x.title` or `x["title"]`, other than `document.title`. */
function isTitleMember(node: unknown): boolean {
  if (!isNode(node) || node.type !== "MemberExpression") return false;
  const { object, property } = node;
  const named =
    isNode(property) &&
    (property.type === "Computed"
      ? isTitle(property.expression)
      : property.type === "Identifier" && isTitle(property));
  // The document's title is the window's name, not a tooltip.
  const document = isNode(object) && object.type === "Identifier" && object.value === "document";
  return named && !document;
}

/** Where a DOM call or assignment sets an element's `title`, and how. */
function domTitle(node: AstNode, properties: boolean): string | null {
  if (node.type === "CallExpression") {
    const { callee } = node;
    // swc's arguments are `{ spread, expression }`, with no `type` of their own.
    const first: unknown = Array.isArray(node.arguments) ? node.arguments[0] : undefined;
    const name =
      typeof first === "object" && first !== null && "expression" in first
        ? first.expression
        : undefined;
    const setter =
      isNode(callee) &&
      callee.type === "MemberExpression" &&
      isNode(callee.property) &&
      callee.property.type === "Identifier" &&
      callee.property.value === "setAttribute";
    return setter && isNode(name) && name.type === "StringLiteral" && isTitle(name)
      ? 'setAttribute("title")'
      : null;
  }
  if (properties && node.type === "AssignmentExpression" && isTitleMember(node.left)) {
    return ".title =";
  }
  return null;
}

/**
 * Finds `title` attributes on elements in one source file (#1011): the editor shows its own
 * tooltips (`Button`'s `tooltip`, `WithTooltip`, the canvas's `data-wf-tip`). It finds them in JSX
 * (written out, or a key of an object spread onto the element) and set by `setAttribute`; with
 * `properties`, also set as a property (`element.title = …`), for code that writes the frame's
 * elements itself, where nothing else has a `title` to set. A component's `title` prop (a
 * dialog's) is no attribute and passes, as do frames, whose `title` names them. `file` says
 * whether it's TSX, and is used for reporting.
 */
export function findTitleAttributes(
  source: string,
  file: string,
  { properties = false }: { readonly properties?: boolean } = {},
): UiStringViolation[] {
  const { ast, lineAt } = parsed(source, file.endsWith(".tsx"));
  const violations: UiStringViolation[] = [];
  for (const node of walk(ast)) {
    const set = domTitle(node, properties);
    if (set !== null) {
      violations.push({ file, line: lineAt(node.span), where: set, text: "title" });
      continue;
    }
    if (node.type !== "JSXOpeningElement") continue;
    const tag = intrinsicTag(node);
    if (tag === null || TITLED_ELEMENTS.has(tag) || !Array.isArray(node.attributes)) continue;
    for (const attribute of node.attributes) {
      if (!isNode(attribute)) continue;
      const titled =
        attribute.type === "JSXAttribute"
          ? attributeName(attribute.name) === "title"
          : hasTitleKey(attribute);
      if (titled) {
        // swc gives a spread its place as `spread`, not `span`.
        const span = attribute.span ?? (attribute.spread as Span | undefined);
        violations.push({ file, line: lineAt(span), where: `<${tag} title>`, text: "title" });
      }
    }
  }
  return violations.toSorted((a, b) => a.line - b.line);
}

/** Whether a file's `title`s are checked: sources, TS or TSX, not their tests or stories. */
export function isTitleCheckedFile(path: string): boolean {
  return /\.tsx?$/.test(path) && !/\.(test|stories|d)\.tsx?$/.test(path);
}

/**
 * Checks every file under `folders` with {@link findTitleAttributes}, and under `propertyFolders`
 * with its `properties` too, relative to `root`.
 */
export function checkTitleFolders(
  folders: readonly string[],
  root: string,
  propertyFolders: readonly string[] = [],
): UiStringViolation[] {
  const check = (within: readonly string[], properties: boolean) =>
    checkEach(within, root, isTitleCheckedFile, (text, path) =>
      findTitleAttributes(text, path, { properties }),
    );
  return [...check(folders, false), ...check(propertyFolders, true)];
}

/** One line per `title` attribute, for the terminal. */
export function formatTitleViolations(violations: readonly UiStringViolation[]): string {
  const lines = violations.map(
    (violation) => `  ${violation.file}:${violation.line}  ${violation.where}`,
  );
  return [
    `Found ${violations.length} title attribute(s). Use Button's tooltip, WithTooltip, or data-wf-tip on the canvas (#1011):`,
    ...lines,
  ].join("\n");
}
