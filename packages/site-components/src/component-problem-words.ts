// What the check of a site's own component (C8, #2166) says to whoever puts its code right: the
// words for each problem, and the problems with what the component says of itself.

import { formatList, formatNumber, plural, t } from "@webforge/i18n";
import {
  COLOR_ROLES,
  COMPONENT_CATEGORY_MAX,
  COMPONENT_DESCRIPTOR_MAX,
  COMPONENT_FIELDS_MAX,
  COMPONENT_LABEL_MAX,
  COMPONENT_SOURCE_MAX,
  type ComponentPlace,
  type ComponentProblem,
  type ComponentProblemCode,
  componentName,
  componentProblem,
  FIELD_NAME_MAX,
  fieldNameSchema,
  isOwnFieldName,
  isRecord,
  jsonLength,
} from "@webforge/model";
import {
  DEFINED_FIELD_OPTIONS,
  DEFINED_ITEM_OPTIONS,
  definedDescriptorSchema,
  REFUSED_FIELD_NAMES,
} from "./defined-descriptor.js";
import { OWN_CLASSES_MAX, OWN_DRAWING_MAX, OWN_FILLED_MAX } from "./own-cleaned.js";
import { OWN_SLIDES_MAX } from "./own-parts.js";

/** Another name for a field that can't be called `name`; undefined where that can't be used either. */
function anotherName(name: string): string | undefined {
  const other = `${name}Text`;
  const taken = REFUSED_FIELD_NAMES.has(other) || !isOwnFieldName(other);
  return taken || !fieldNameSchema.safeParse(other).success ? undefined : other;
}

/** The text colour the theme has for the background `name`, if that's one of the theme's own. */
function textOn(name: string): string | undefined {
  const role = COLOR_ROLES.find((each) => name === `bg-${each}`);
  if (role === undefined) return undefined;
  if (role === "base-content") return "text-base-100";
  if (role.endsWith("-content")) return `text-${role.slice(0, -"-content".length)}`;
  return `text-${role.startsWith("base-") ? "base" : role}-content`;
}

/** The most lines the words give besides the first: the rest are counted. */
const LINES_MAX = 4;

/**
 * The problems found in what the code drew: a line of the code that has the same name is likely one
 * to put right too, and may not be. The rest are read from the code itself, or seen as it ran.
 */
const FOUND_BY_NAME: ReadonlySet<ComponentProblemCode> = new Set([
  "address",
  "address-in-text",
  "taken-out",
  "form",
  "class-loads",
  "class-sign",
  "class-slash",
  "class-function",
  "class-written",
  "class-at-rule",
  "class-page",
  "class-round-parts",
  "class-arrow",
  "background",
  "no-such-field",
  "no-such-option",
]);

/** The words for `problem`, with the other lines that have it (#3140). */
function wordsWithLines(problem: ComponentProblem): string {
  const { code, alsoOn = [] } = problem;
  const words = wordsOf(problem);
  if (alsoOn.length === 0) return words;
  const lines = formatList(alsoOn.slice(0, LINES_MAX).map(String), {
    more: Math.max(0, alsoOn.length - LINES_MAX),
  });
  const how = FOUND_BY_NAME.has(code) ? "mayAlsoBeOn" : "alsoOn";
  return plural(`componentCheck.${how}`, alsoOn.length, { problem: words, lines });
}

/**
 * The words for `problem`: what's wrong, then what to do, the other lines that have it, and when it
 * happens if not at once. Its first line and `details` go beside them.
 */
export function problemWords(problem: ComponentProblem): string {
  const words = wordsWithLines(problem);
  return problem.when === undefined
    ? words
    : t("componentCheck.when", {
        problem: words,
        when: t(`componentCheck.when.${problem.when}`),
      });
}

function wordsOf({ code, field = "", name = "" }: ComponentProblem): string {
  switch (code) {
    case "too-long":
      return t("componentCheck.too-long", { max: formatNumber(COMPONENT_SOURCE_MAX) });
    case "label":
      return t("componentCheck.label", { max: COMPONENT_LABEL_MAX });
    case "category":
      return t("componentCheck.category", { max: COMPONENT_CATEGORY_MAX });
    case "too-many-fields":
      return t("componentCheck.too-many-fields", { max: COMPONENT_FIELDS_MAX });
    case "tags":
    case "import":
    case "no-such-name":
    case "network":
    case "address":
    case "address-in-text":
    case "handler":
    case "taken-out":
    case "class-loads":
    case "class-sign":
    case "class-slash":
    case "class-function":
    case "class-written":
    case "class-at-rule":
    case "class-page":
    case "class-round-parts":
    case "class-arrow":
      return t(`componentCheck.${code}`, { name });
    case "background": {
      const other = textOn(name);
      return other === undefined
        ? t("componentCheck.background.any", { name })
        : t("componentCheck.background", { name, other });
    }
    case "own-name": {
      const other = anotherName(name);
      return other === undefined
        ? t("componentCheck.own-name", { name })
        : t("componentCheck.own-name.such-as", { name, other });
    }
    case "field-name":
      return t("componentCheck.field-name", { name, max: FIELD_NAME_MAX });
    case "field-kind": {
      const kinds = Object.keys(field.includes(".") ? DEFINED_ITEM_OPTIONS : DEFINED_FIELD_OPTIONS);
      return t("componentCheck.field-kind", { field, kinds: formatList(kinds, { type: "or" }) });
    }
    case "definition":
      return name === ""
        ? t("componentCheck.definition")
        : t("componentCheck.definition.extra", { name });
    case "part-missing":
    case "part-wrong":
      return field === ""
        ? t(`componentCheck.${code}`, { name })
        : t(`componentCheck.${code}.field`, { field, name });
    case "field-option":
      return t("componentCheck.field-option", { field, name });
    case "drawing-too-long":
      return t("componentCheck.drawing-too-long", { max: formatNumber(OWN_DRAWING_MAX) });
    case "filled-too-long":
      return t("componentCheck.filled-too-long", { max: formatNumber(OWN_FILLED_MAX) });
    case "too-many-slides":
      return t("componentCheck.too-many-slides", { max: OWN_SLIDES_MAX });
    case "too-many-classes":
      return t("componentCheck.too-many-classes", { max: OWN_CLASSES_MAX });
    case "no-such-field":
      return field === ""
        ? t("componentCheck.no-such-field", { name })
        : t("componentCheck.no-such-field.item", { name, field });
    case "no-such-option":
    case "option-needed":
      return t(`componentCheck.${code}`, { field, name });
    case "choices":
    case "no-default":
    case "default-value":
    case "placed-default":
    case "stray-default":
    case "item-id":
      return t(`componentCheck.${code}`, { field });
    default:
      return t(`componentCheck.${code}`);
  }
}

/** One of zod's issues, as far as it's read here. */
type Issue = Readonly<{
  code?: string;
  path: readonly PropertyKey[];
  params?: unknown;
  keys?: readonly string[];
  issues?: readonly Issue[];
}>;

/** The problem a schema of Webforge's own named with its issue. */
const namedIn = ({ params }: Issue): ComponentProblemCode | undefined =>
  isRecord(params) ? (params.problem as ComponentProblemCode | undefined) : undefined;

/** Which field `path` is in, a list's item's as `prices.photo`, and what's after it. */
function fieldAt(path: readonly string[]): { field?: string; rest: readonly string[] } {
  const [part, name, inside, itemField, ...rest] = path;
  if (name === undefined || (part !== "fields" && part !== "defaults")) return { rest: path };
  // In a list's value, each item has its number first.
  const inItem =
    part === "fields" ? inside === "fields" || inside === "defaults" : /^\d+$/.test(inside ?? "");
  return inItem && itemField !== undefined && !(part === "defaults" && itemField === "id")
    ? { field: `${name}.${itemField}`, rest }
    : { field: name, rest: path.slice(2) };
}

/** Whether `defined` has something at `path`. */
function isThere(defined: unknown, path: readonly string[]): boolean {
  let at = defined;
  for (const part of path) at = isRecord(at) && Object.hasOwn(at, part) ? at[part] : undefined;
  return at !== undefined;
}

/**
 * What `issue`, one of {@link definedDescriptorSchema}'s with `defined`, is to whoever wrote the
 * definition.
 */
function problemsIn(issue: Issue, defined: unknown): Omit<ComponentProblem, "line">[] {
  const path = issue.path.map(String);
  const { field, rest } = fieldAt(path);
  const own = namedIn(issue);
  const last = path.at(-1);
  // A name is refused as its record's key: for being Webforge's own, or for how it's written.
  if (issue.code === "invalid_key") {
    const reserved = issue.issues?.some((each) => namedIn(each) === "own-name") === true;
    const written = issue.issues?.some((each) => namedIn(each) === undefined) === true;
    const code = reserved && !written ? "own-name" : "field-name";
    return [{ code, name: last }];
  }
  if (own === "own-name") return [{ code: own, name: last }];
  const [part] = path;
  if (own === undefined && (part === "label" || part === "place" || part === "category")) {
    return [{ code: part }];
  }
  const extra = issue.code === "unrecognized_keys" ? (issue.keys ?? []) : [];
  if (field === undefined) {
    if (own !== undefined) return [{ code: own }];
    // With nothing extra, it's no object at all: its own `toJSON` can give anything.
    if (part === undefined && extra.length === 0) return [{ code: "definition" }];
    if (part === undefined) return extra.map((name) => ({ code: "definition", name }));
    return [{ code: isThere(defined, [part]) ? "part-wrong" : "part-missing", name: part }];
  }
  if (own !== undefined && own !== "field-option") return [{ code: own, field }];
  if (path[0] === "defaults") return [{ code: "default-value", field }];
  // The kind decides what else a field may have, so it's what zod reads first.
  if (rest[0] === "kind") return [{ code: "field-kind", field }];
  if (extra.length > 0) return extra.map((name) => ({ code: "field-option", field, name }));
  // A field that's no object at all has none of its options: its kind comes first.
  const [option = "kind"] = rest;
  if (own !== undefined) return [{ code: own, field, name: option }];
  const at = [...path.slice(0, path.length - rest.length), option];
  return [{ code: isThere(defined, at) ? "part-wrong" : "part-missing", field, name: option }];
}

/** The line of the innermost part of the definition that has `path` in it, from `places`. */
function lineOf(path: readonly string[], places: ReadonlyMap<string, number>): number | undefined {
  for (let length = path.length; length > 0; length -= 1) {
    const line = places.get(path.slice(0, length).join("."));
    if (line !== undefined) return line;
  }
  return undefined;
}

/**
 * What a component says of itself, checked: its descriptor, or what's wrong with it, each with the
 * line `places` has for that part. `defined` is what someone else's code gave, so it's `unknown`.
 */
export function readDefinition(
  defined: unknown,
  places: readonly ComponentPlace[] = [],
):
  | { readonly descriptor: ReturnType<typeof definedDescriptorSchema.parse> }
  | { readonly problems: readonly ComponentProblem[] } {
  // First, as main reads this: a huge one has as many faults, each of them work (#2166).
  if (isRecord(defined)) {
    const { fields, defaults } = defined;
    if ((jsonLength({ fields, defaults }) ?? 0) > COMPONENT_DESCRIPTOR_MAX) {
      return { problems: [componentProblem("fields-too-long")] };
    }
  }
  const parsed = definedDescriptorSchema.safeParse(defined);
  const lines = new Map(places.map(({ path, line }) => [path, line]));
  if (parsed.success) {
    // Only here, not in the schema a site's file is read by: one that has it already still draws.
    return componentName(parsed.data) === ""
      ? { problems: [componentProblem("label", { line: lineOf(["label"], lines) })] }
      : { descriptor: parsed.data };
  }
  return {
    problems: parsed.error.issues.flatMap((issue) => {
      const path = issue.path.map(String);
      return problemsIn(issue as Issue, defined).map(({ code, ...about }) => {
        // What's extra is under its own name, which the issue's path leaves out.
        const isExtra = issue.code === "unrecognized_keys" && about.name !== undefined;
        const line = lineOf(isExtra ? [...path, about.name ?? ""] : path, lines);
        return componentProblem(code, { ...about, line });
      });
    }),
  };
}
