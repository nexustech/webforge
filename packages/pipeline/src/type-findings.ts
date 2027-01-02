import { type ComponentProblem, componentProblem, worstProblems } from "@webforge/model";
import ts from "typescript6";

// What TypeScript finds in a component, as the check's own problems (#2167). Each is known by
// TypeScript's number for it and by the code it's about, never by reading its sentence, which a new
// version could word another way. A name the check without types finds too has the same code, field
// and name here, so the two are told once.

/** What a component's types say is wrong with it. */
export type CheckedTypes = {
  /**
   * In its code. While its description is wrong, only names nothing has: that makes mistakes of
   * sound code of the rest.
   */
  readonly found: readonly ComponentProblem[];
  /** In what it says of itself: its fields and their defaults, which are read without types too. */
  readonly inDescription: readonly ComponentProblem[];
};

/** What a component's findings are read with. */
type Reading = {
  readonly file: ts.SourceFile;
  readonly checker: ts.TypeChecker;
  /** Whether `node` is in `@webforge/component`'s own types. */
  readonly isContract: (node: ts.Node) => boolean;
};

/** TypeScript's numbers for what has a code of its own here. Any other is `type-other`. */
const ABOUT: Readonly<Record<number, "member" | "name" | "comparison" | "given">> = {
  // "Property … does not exist on type", and with "Did you mean".
  2339: "member",
  2551: "member",
  // "Cannot find name", and its likes: with a suggestion, for a shorthand, for a library's.
  2304: "name",
  2503: "name",
  2552: "name",
  2580: "name",
  2581: "name",
  2582: "name",
  2583: "name",
  2584: "name",
  2591: "name",
  2592: "name",
  2593: "name",
  2694: "name",
  2833: "name",
  2867: "name",
  2868: "name",
  18004: "name",
  // "Module … has no exported member", and with "Did you mean".
  2305: "name",
  2614: "name",
  2724: "name",
  // "This comparison appears to be unintentional", and a `case` that can't be.
  2367: "comparison",
  2678: "comparison",
  // What's given doesn't fit: an attribute of a tag or a helper, often.
  2322: "given",
  2326: "given",
  2353: "given",
  2559: "given",
  2561: "given",
  2739: "given",
  2740: "given",
  2741: "given",
  2820: "given",
};

/**
 * What nobody is told: a module that can't be imported, which the read of the code says, and a
 * comment that does nothing: it hides an error that isn't there, or asks for a file, which no
 * component is given.
 */
const UNTOLD: ReadonlySet<number> = new Set([2307, 2578, 2688, 2792, 2882, 6053, 6231]);

/** What TypeScript says of code for having no types, as plain JavaScript hasn't: nobody is told. */
const isOfNoTypes = (code: number): boolean => code >= 7000 && code < 8000;

/** The values only a helper can show, by the contract's names for them. */
const PLACED_VALUES: ReadonlySet<string> = new Set(["RichTextValue", "PictureValue", "LinkValue"]);

/** The problems one of TypeScript's errors comes to, without their line. None: it isn't worth telling. */
type Told = readonly Omit<ComponentProblem, "line">[];

const lineOf = ({ file, start }: ts.Diagnostic): number | undefined =>
  file === undefined || start === undefined
    ? undefined
    : file.getLineAndCharacterOfPosition(start).line + 1;

/** One that has no words of its own here, with TypeScript's. */
const other = ({ messageText }: ts.Diagnostic): Told => [
  { code: "type-other", details: ts.flattenDiagnosticMessageText(messageText, " ") },
];

const problemsOf = (error: ts.Diagnostic, told: Told): ComponentProblem[] =>
  told.map(({ code, ...about }) => componentProblem(code, { ...about, line: lineOf(error) }));

/** What's told of code TypeScript can't read, from its first error: of the rest it can only guess. */
export const unreadable = (error: ts.Diagnostic): CheckedTypes => ({
  found: problemsOf(error, other(error)),
  inDescription: [],
});

/** What TypeScript's `errors` in a component come to. */
export function findingsIn(errors: readonly ts.Diagnostic[], reading: Reading): CheckedTypes {
  const definition = definitionIn(reading);
  const found: ComponentProblem[] = [];
  const inDescription: ComponentProblem[] = [];
  for (const error of errors) {
    if (UNTOLD.has(error.code) || isOfNoTypes(error.code)) continue;
    const node = nodeAt(reading.file, error);
    // One of Node's own is told of by another number, as a name that isn't there.
    if (ts.isStringLiteral(node) && isImport(node.parent)) continue;
    if (isDescription(node, definition)) inDescription.push(...problemsOf(error, other(error)));
    else found.push(...problemsOf(error, toldOf(error, node, definition, reading)));
  }
  return {
    found: worstProblems(
      inDescription.length > 0 ? found.filter(({ code }) => code === "type-unknown") : found,
    ),
    inDescription: worstProblems(inDescription),
  };
}

const isImport = (node: ts.Node): boolean =>
  ts.isImportDeclaration(node) || ts.isExportDeclaration(node);

/** The innermost node that holds all `error` is about. */
function nodeAt(file: ts.SourceFile, { start = 0, length = 0 }: ts.Diagnostic): ts.Node {
  let at: ts.Node = file;
  for (;;) {
    const inside: ts.Node | undefined = ts.forEachChild(at, (child) =>
      child.getStart(file) <= start && start + length <= child.end ? child : undefined,
    );
    if (inside === undefined) return at;
    at = inside;
  }
}

/** What the component gives `defineCustomComponent`; undefined where it calls no such thing. */
function definitionIn({ file, checker, isContract }: Reading): ts.Expression | undefined {
  const left: ts.Node[] = [file];
  for (let node = left.pop(); node !== undefined; node = left.pop()) {
    if (ts.isCallExpression(node)) {
      const declared = checker.getResolvedSignature(node)?.declaration;
      if (
        declared !== undefined &&
        isContract(declared) &&
        ts.isFunctionDeclaration(declared) &&
        declared.name?.text === "defineCustomComponent"
      ) {
        return node.arguments[0];
      }
    }
    ts.forEachChild(node, (child) => {
      left.push(child);
    });
  }
  return undefined;
}

/** Whether `node` is in the component's description: in its definition, and not in its `render`. */
function isDescription(node: ts.Node, definition: ts.Expression | undefined): boolean {
  let inside: ts.Node | undefined;
  for (let at = node; at !== undefined; at = at.parent) {
    if (at === definition) return !isRender(inside);
    inside = at;
  }
  return false;
}

const isRender = (part: ts.Node | undefined): boolean =>
  part !== undefined &&
  ts.isObjectLiteralElement(part) &&
  part.name !== undefined &&
  (ts.isIdentifier(part.name) || ts.isStringLiteralLike(part.name)) &&
  part.name.text === "render";

function toldOf(
  error: ts.Diagnostic,
  node: ts.Node,
  definition: ts.Expression | undefined,
  reading: Reading,
): Told {
  const about = ABOUT[error.code];
  if (about !== "name" && (isOfEmpty(node, reading) || isLeftOut(error, node, reading))) return [];
  switch (about) {
    case "name":
      return [{ code: "type-unknown", name: node.getText(reading.file) }];
    case "member":
      return missingField(node, definition, reading) ?? other(error);
    case "comparison":
      return wrongChoice(node, reading) ?? other(error);
    case "given":
      return wronglyGiven(node, reading) ?? other(error);
    default:
      return other(error);
  }
}

/**
 * Whether `node` is put in a list that's empty where it's made, or read from one: `useState([])`.
 * TypeScript takes it that nothing ever goes in, where code without types can't say what does.
 */
function isOfEmpty(node: ts.Node, { checker }: Reading): boolean {
  const { parent } = node;
  const isNever = (type: ts.Type | undefined) =>
    type !== undefined && (type.flags & ts.TypeFlags.Never) !== 0;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return isNever(checker.getTypeAtLocation(parent.expression));
  }
  return ts.isExpression(node) && isNever(checker.getContextualType(node));
}

/** "Expected 2 arguments, but got 1". */
const ARGUMENTS = 2554;

/** Whether `error` is of an argument left out of a call whose function gives it no type: it may be. */
function isLeftOut({ code }: ts.Diagnostic, node: ts.Node, { checker }: Reading): boolean {
  if (code !== ARGUMENTS) return false;
  let at = node;
  while (!ts.isCallExpression(at)) {
    if (at.parent === undefined) return false;
    at = at.parent;
  }
  const left = checker.getResolvedSignature(at)?.declaration?.parameters.slice(at.arguments.length);
  return left !== undefined && left.length > 0 && left.every((each) => !isTyped(each));
}

/** Whether a parameter says what it takes. */
const isTyped = (each: ts.Node): boolean => ts.isParameter(each) && each.type !== undefined;

/** A name that isn't one of the component's fields, nor of a list's items': `node`, as it's read. */
function missingField(
  node: ts.Node,
  definition: ts.Expression | undefined,
  { file, checker, isContract }: Reading,
): Told | undefined {
  const { parent } = node;
  const from =
    ts.isPropertyAccessExpression(parent) && parent.name === node
      ? parent.expression
      : ts.isBindingElement(parent)
        ? parent.parent
        : undefined;
  if (from === undefined) return undefined;
  const values = checker.getNonNullableType(checker.getTypeAtLocation(from));
  const alias = values.aliasSymbol;
  if (alias === undefined || !alias.declarations?.some(isContract)) return undefined;
  const name = node.getText(file);
  if (alias.name === "Values") return [{ code: "no-such-field", name }];
  if (alias.name !== "Item" || definition === undefined) return undefined;
  const list = listOf(values, definition, checker);
  return list === undefined ? undefined : [{ code: "no-such-field", name, field: list }];
}

/** The name of the list whose items are `item`, among the values `render` is given. */
function listOf(
  item: ts.Type,
  definition: ts.Expression,
  checker: ts.TypeChecker,
): string | undefined {
  const render = checker.getContextualType(definition)?.getProperty("render");
  const [signature] =
    render === undefined ? [] : checker.getTypeOfSymbol(render).getCallSignatures();
  const [given] = signature?.getParameters() ?? [];
  if (given === undefined) return undefined;
  return checker
    .getTypeOfSymbol(given)
    .getProperties()
    .find((field) => checker.getTypeOfSymbol(field).getNumberIndexType() === item)?.name;
}

/** A choice compared with a text it can't be: `tone === "brnd"`, or as a `case`. */
function wrongChoice(node: ts.Node, { file, checker }: Reading): Told | undefined {
  const sides = comparedAt(node);
  const text = sides?.find(ts.isStringLiteralLike);
  const choice = sides?.find((side) => side !== text);
  if (text === undefined || choice === undefined) return undefined;
  const symbol = checker.getSymbolAtLocation(
    ts.isPropertyAccessExpression(choice) ? choice.name : choice,
  );
  if (symbol === undefined) return undefined;
  // As it's declared, not as what's round it narrows it: a choice already ruled out is still one.
  const type = checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
  const choices = type.isUnion() ? type.types : [];
  const isChoice = (each: ts.Type) => each.isStringLiteral() && each.value === text.text;
  if (!choices.every((each) => each.isStringLiteral()) || choices.length === 0) return undefined;
  if (choices.some(isChoice)) return undefined;
  const [declared] = symbol.declarations ?? [];
  // `({ tone: colour }) =>` reads the field `tone`.
  const field =
    declared !== undefined && ts.isBindingElement(declared) && declared.propertyName !== undefined
      ? declared.propertyName.getText(file)
      : symbol.name;
  return [{ code: "type-choice", field, name: text.text }];
}

/** The two things compared at `node`. */
function comparedAt(node: ts.Node): readonly ts.Expression[] | undefined {
  if (ts.isBinaryExpression(node)) return [node.left, node.right].map(bare);
  const { parent } = node;
  return ts.isCaseClause(parent) && parent.expression === node
    ? [bare(parent.expression), bare(parent.parent.parent.expression)]
    : undefined;
}

/** `expression` without the brackets round it. */
function bare(expression: ts.Expression): ts.Expression {
  let at = expression;
  while (ts.isParenthesizedExpression(at)) at = at.expression;
  return at;
}

/** What a tag or a helper is given and can't use, or isn't given and needs. */
function wronglyGiven(node: ts.Node, { file, checker }: Reading): Told | undefined {
  const attribute = attributeAt(node);
  const tag = attribute?.parent.parent ?? tagAt(node);
  if (tag === undefined) return undefined;
  const field = tag.tagName.getText(file);
  if (attribute !== undefined && ts.isIdentifier(tag.tagName) && /^[a-z]/.test(field)) {
    // React draws a plain tag with whatever it's given, but for what only a helper can show.
    const { initializer } = attribute;
    const given =
      initializer !== undefined && ts.isJsxExpression(initializer)
        ? initializer.expression
        : undefined;
    return given !== undefined && isPlacedValue(given, checker)
      ? [{ code: "type-value", field, name: attribute.name.getText(file) }]
      : [];
  }
  const takes = checker.getContextualType(tag.attributes);
  if (takes === undefined) return undefined;
  const isTaken = (name: string) => checker.getPropertyOfType(takes, name) !== undefined;
  if (attribute !== undefined) {
    const name = attribute.name.getText(file);
    return [{ code: isTaken(name) ? "type-value" : "no-such-option", field, name }];
  }
  // A part whose options have no types says nothing of which it can do without.
  const [options] = checker.getResolvedSignature(tag)?.declaration?.parameters ?? [];
  if (options !== undefined && !isTyped(options)) return [];
  const given = givenTo(tag, checker);
  const missing = takes
    .getProperties()
    .filter(({ name, flags }) => (flags & ts.SymbolFlags.Optional) === 0 && !given.has(name));
  return missing.length === 0
    ? undefined
    : missing.map(({ name }) => ({ code: "option-needed", field, name }));
}

/** The names of all `tag` is given: its attributes, what's spread in it, and what's between its ends. */
function givenTo(tag: ts.JsxOpeningLikeElement, checker: ts.TypeChecker): ReadonlySet<string> {
  const names = tag.attributes.properties.flatMap((each) =>
    ts.isJsxAttribute(each)
      ? [each.name.getText()]
      : checker
          .getTypeAtLocation(each.expression)
          .getProperties()
          .map(({ name }) => name),
  );
  const hasChildren = ts.isJsxElement(tag.parent) && tag.parent.children.length > 0;
  return new Set([...names, ...(hasChildren ? ["children"] : [])]);
}

/** The attribute `node` is the name of, or is in the value of, as far as that's written out there. */
function attributeAt(node: ts.Node): ts.JsxAttribute | undefined {
  for (let at = node; at !== undefined; at = at.parent) {
    if (ts.isJsxAttribute(at)) return at;
    const isWritten =
      ts.isIdentifier(at) ||
      ts.isStringLiteralLike(at) ||
      ts.isComputedPropertyName(at) ||
      ts.isPropertyAssignment(at) ||
      ts.isShorthandPropertyAssignment(at) ||
      ts.isObjectLiteralExpression(at) ||
      ts.isParenthesizedExpression(at) ||
      ts.isJsxExpression(at);
    if (!isWritten) return undefined;
  }
  return undefined;
}

/** The tag `node` is the name of. */
function tagAt(node: ts.Node): ts.JsxOpeningLikeElement | undefined {
  const { parent } = node;
  return (ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) &&
    parent.tagName === node
    ? parent
    : undefined;
}

/** Whether `given` is rich text, a picture or a link, or may be. */
function isPlacedValue(given: ts.Expression, checker: ts.TypeChecker): boolean {
  const { symbol } = checker.getNonNullableType(checker.getTypeAtLocation(given));
  return symbol !== undefined && PLACED_VALUES.has(symbol.name);
}
