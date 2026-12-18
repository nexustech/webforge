import { t } from "@webforge/i18n";
import { sameJson } from "@webforge/model";
import { useState } from "react";
import type { FieldKind, ListChange, ListItem } from "../edit/field-spec.js";
import type { FormActions, FormField, FormIssue, FormSpec, FormValues } from "./form-spec.js";

/** What saving a form gives: the checked value and the groups whose fields changed, or nothing. */
export type FormSubmit<Out> =
  | { readonly ok: true; readonly output: Out; readonly changedGroups: readonly string[] }
  | { readonly ok: false };

/** A form being edited: its spec, values, fields and problems, and what changes and saves it. */
export type FormState<V extends FormValues, Out> = Pick<FormActions, "validate"> & {
  readonly spec: FormSpec<V, Out>;
  readonly values: V;
  readonly fields: readonly FormField[];
  /**
   * The problems to show now (UR-3, #1756): those of the fields the person has changed and then
   * left, as they are now, so each clears as it's corrected; after a Save, all of them, and after
   * a `validate`, those it counts. Never one on a key of a field still being typed in, nor one of
   * a field that started wrong and hasn't been changed.
   */
  readonly issues: readonly FormIssue[];
  /** Every problem the values have now, shown or not: why a held Save is off (`holdSave`). */
  readonly problems: readonly FormIssue[];
  /** Whether the values pass now. */
  readonly valid: boolean;
  /** Sets field `name`'s value; a `list` field takes a {@link ListChange}. */
  readonly change: (name: string, value: unknown) => void;
  /**
   * The focus has left field `name` (#1756): once it has been changed, its problems show from now
   * on. Leaving for the dialog's way out isn't leaving it (`Form` doesn't call this then).
   */
  readonly leave: (name: string) => void;
  /** Checks the values; from now on their problems show as they change. */
  readonly submit: () => FormSubmit<Out>;
  /**
   * How many times Save or `validate` was tried: the form shows, and focuses, the first problem
   * after each failed one.
   */
  readonly attempts: number;
  /**
   * Whether a value differs from where the form started, so closing it would throw something away
   * (#1439). A field emptied again counts as unchanged.
   */
  readonly changed: boolean;
};

/** The fields of `spec` for `values`. */
const fieldsOf = <V extends FormValues>(spec: FormSpec<V, unknown>, values: V) =>
  typeof spec.fields === "function" ? spec.fields(values) : spec.fields;

/** A schema issue's path as plain keys. */
const keysOf = (path: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined) =>
  (path ?? []).map((segment) => (typeof segment === "object" ? segment.key : segment));

/** Checks `values` against `spec`: its own check first, then its schema. */
export function checkForm<V extends FormValues, Out>(
  spec: FormSpec<V, Out>,
  values: V,
):
  | { readonly output: Out; readonly issues: readonly [] }
  | { readonly issues: readonly FormIssue[] } {
  const own = spec.check?.(values) ?? [];
  const result = spec.schema["~standard"].validate(spec.toModel(values));
  if (result instanceof Promise) throw new Error("A form's schema must check synchronously");
  const issues = [
    ...own,
    ...(result.issues ?? []).map((issue) => ({ path: keysOf(issue.path), message: issue.message })),
  ];
  return result.issues === undefined && issues.length === 0
    ? { output: result.value, issues: [] }
    : { issues };
}

/**
 * Whether a kind can be marked as optional (UR-4, #1757): one typed into, whose value can be left
 * empty. Not a list (it's empty with no items, which its own add button says) nor a choice, which
 * always holds one. Every kind says which, so a new one must choose.
 */
const EMPTIABLE: Readonly<Record<FieldKind, boolean>> = {
  text: true,
  number: true,
  time: true,
  code: true,
  list: false,
  box: false,
  classes: false,
  image: false,
  themeColor: false,
  select: false,
  toggle: false,
  slider: false,
  color: false,
  spacing: false,
  link: false,
  icon: false,
  choice: false,
  multiChoice: false,
  imageChoice: false,
  action: false,
  font: false,
  pages: false,
};

/**
 * Whether `field` may be left empty (UR-4, #1757): as it says, or for a field typed into, whether
 * `values` with it emptied pass its checks, its own, the spec's and the schema's, so the mark can't
 * drift from them. A choice is never marked: it always holds one. `problems` are `values`' own,
 * which answer for a field that's empty already, as most are in a new site, with no check of its
 * own.
 */
export function optionalOf<V extends FormValues, Out>(
  spec: FormSpec<V, Out>,
  values: V,
  field: FormField,
  problems: readonly FormIssue[],
): boolean {
  // A field that can't be changed isn't one to leave empty or fill in.
  if (field.disabled === true) return false;
  if (field.optional !== undefined) return field.optional;
  if (!EMPTIABLE[field.kind as FieldKind]) return false;
  if (field.kind === "text" && field.validate?.("") !== undefined) return false;
  const empty = values[field.name] === "";
  const issues = empty ? problems : checkForm(spec, { ...values, [field.name]: "" } as V).issues;
  return issueOf(field, issues) === undefined;
}

/** A path as a field's pattern: dotted, any list position as `*`. */
const patternOf = (path: readonly PropertyKey[]) =>
  path.map((key) => (typeof key === "number" ? "*" : String(key))).join(".");

/** Whether `issue` is about `field`: at its path, or inside it (a part of it, an item of a list). */
export function concerns(field: FormField, issue: FormIssue): boolean {
  const own = field.path ?? field.name;
  const pattern = patternOf(issue.path);
  return pattern === own || own === "" || pattern.startsWith(`${own}.`);
}

/**
 * The message of `field`'s first problem in `issues`, if any. A list's are those about the list
 * itself: its items' show by their fields ({@link itemIssuesOf}). An empty field's names it, as
 * it's shown ("Fill in “Host”.", #1737), where the general message can't.
 */
export function issueOf(field: FormField, issues: readonly FormIssue[]): string | undefined {
  const message = issues.find(
    (issue) =>
      concerns(field, issue) &&
      (field.kind !== "list" || patternOf(issue.path) === (field.path ?? field.name)),
  )?.message;
  return message === undefined ? undefined : namingField(message, field.label);
}

/** `message`, or for an empty field the one that names it, as it's shown (#1737). */
const namingField = (message: string, label: string) =>
  message === t("form.error.empty") ? t("form.error.emptyNamed", { label }) : message;

/** The keys of `field`'s path in the form's values: none for a field at the root (`""`). */
const fieldKeys = (field: FormField) =>
  (field.path ?? field.name).split(".").filter((part) => part !== "");

/** Where a list's item shows `issue`, if it does: the item, and the field of it that shows it. */
type ItemPlace = { readonly item: ListItem; readonly name: string; readonly label: string };

/**
 * Where `field`, a list, shows `issue` among `items`: at the item's field the path names
 * (`social.profiles.2.url` is the third item's `url`). A problem about the item itself
 * (`allowedExternalUrls.0`, a list of plain values, #2612) shows at its field when it has only
 * one; an item of several fields doesn't say which, so such a problem isn't placed here and the
 * form shows it above its fields ({@link unplacedIssues}).
 */
function itemPlaceOf(
  field: FormField,
  items: readonly ListItem[],
  issue: FormIssue,
): ItemPlace | undefined {
  if (field.kind !== "list") return undefined;
  const own = fieldKeys(field);
  const keys = issue.path;
  if (!own.every((part, at) => String(keys[at]) === part)) return undefined;
  const index = keys[own.length];
  const item = typeof index === "number" ? items[index] : undefined;
  if (item === undefined) return undefined;
  const name = keys[own.length + 1];
  const [only, ...others] = field.itemFields;
  const sub =
    name === undefined
      ? others.length === 0
        ? only
        : undefined
      : field.itemFields.find((each) => each.name === String(name));
  return sub === undefined ? undefined : { item, name: sub.name, label: sub.label };
}

/**
 * A list field's problems by item, as its renderer shows them: by the item's id, then the field's
 * name ({@link itemPlaceOf}). Its first problem each; a field's own before one about its item.
 */
export function itemIssuesOf(
  field: FormField,
  items: readonly ListItem[],
  issues: readonly FormIssue[],
): Readonly<Record<string, Readonly<Record<string, string>>>> {
  const own = fieldKeys(field).length;
  const found: Record<string, Record<string, string>> = {};
  const fieldsFirst = [
    ...issues.filter((issue) => issue.path.length > own + 1),
    ...issues.filter((issue) => issue.path.length <= own + 1),
  ];
  for (const issue of fieldsFirst) {
    const place = itemPlaceOf(field, items, issue);
    if (place === undefined) continue;
    const byField = found[place.item.id] ?? {};
    // An item's empty field names itself too, as a form's does.
    byField[place.name] ??= namingField(issue.message, place.label);
    found[place.item.id] = byField;
  }
  return found;
}

/** Whether `field` shows `issue`: as its own, or a list's at one of its items ({@link itemPlaceOf}). */
function shows(field: FormField, values: FormValues, issue: FormIssue): boolean {
  return (
    issueOf(field, [issue]) !== undefined ||
    itemPlaceOf(field, itemsOf(values[field.name]), issue) !== undefined
  );
}

/**
 * The problems in `issues` that none of `fields` shows, which the form shows above them: so a Save
 * that says "Fix the ones marked" always has one marked (#2612), whatever path a check gives.
 */
export const unplacedIssues = (
  fields: readonly FormField[],
  values: FormValues,
  issues: readonly FormIssue[],
) => issues.filter((issue) => !fields.some((field) => shows(field, values, issue)));

/** The groups of the fields whose values differ between `before` and `after`, in the form's order. */
export function changedGroups<V extends FormValues>(
  spec: FormSpec<V, unknown>,
  before: V,
  after: V,
): readonly string[] {
  const changed = new Set(
    fieldsOf(spec, after)
      .filter((field) => !sameJson(before[field.name], after[field.name]))
      .map((field) => field.group ?? ""),
  );
  const order = spec.groups?.map((group) => group.id) ?? [""];
  return order.filter((group) => changed.has(group));
}

/** `items` after a list field's `change`; a new item is `newItem`'s values with a fresh id. */
export function applyListChange(
  items: readonly ListItem[],
  change: ListChange,
  newItem: () => FormValues = () => ({}),
): readonly ListItem[] {
  switch (change.type) {
    case "add":
      return [...items, { ...newItem(), id: crypto.randomUUID() }];
    case "remove":
      return items.filter((item) => item.id !== change.id);
    case "edit":
      return items.map((item) =>
        item.id === change.id ? { ...item, [change.name]: change.value } : item,
      );
    case "move": {
      const moved = items.find((item) => item.id === change.id);
      if (moved === undefined) return items;
      const rest = items.filter((item) => item !== moved);
      return [...rest.slice(0, change.to), moved, ...rest.slice(change.to)];
    }
  }
}

/** A list field's items in `value`, which holds them when it is an array. */
export const itemsOf = (value: unknown): readonly ListItem[] =>
  Array.isArray(value) ? (value as readonly ListItem[]) : [];

/** Nothing in a field: empty text, an empty list, or no value at all, which a field shows alike. */
const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/**
 * Whether any value differs between `before` and `after` (#1439): a field typed in and emptied
 * again, or a list added to and emptied again, is the same as one never touched.
 */
export function valuesChanged(before: FormValues, after: FormValues): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].some((key) => {
    const was = before[key];
    const now = after[key];
    return !(isEmpty(was) && isEmpty(now)) && !sameJson(was, now);
  });
}

/** Edits a form of `spec`, starting from `initial` (2.21): its values, problems and Save. */
export function useForm<V extends FormValues, Out>(
  spec: FormSpec<V, Out>,
  initial: V,
): FormState<V, Out> {
  // `touched`: the fields whose value changed; `left`: those of them the focus has since left.
  const [{ values, left }, setState] = useState({
    values: initial,
    touched: new Set<string>(),
    left: new Set<string>(),
  });
  const [first] = useState(initial);
  const [attempts, setAttempts] = useState(0);
  // The problems a `validate` counts, until Save shows them all.
  const [counts, setCounts] = useState<{ readonly only?: (issue: FormIssue) => boolean }>({});
  const fields = fieldsOf(spec, values);
  const all = checkForm(spec, values).issues;
  const issues =
    attempts > 0
      ? counts.only === undefined
        ? all
        : all.filter(counts.only)
      : all.filter((issue) =>
          fields.some((field) => left.has(field.name) && issueOf(field, [issue]) !== undefined),
        );

  // From the values as they are when the change applies, so changes made together (a link and its
  // anchor, a preset filling several fields) all count.
  // Every field whose value it changes (adjust's too) is touched: its problems show once it's left.
  const change = (name: string, value: unknown) =>
    setState((current) => {
      const field = fieldsOf(spec, current.values).find((each) => each.name === name);
      const next =
        field?.kind === "list"
          ? applyListChange(itemsOf(current.values[name]), value as ListChange, field.newItem)
          : value;
      const changed = { ...current.values, [name]: next } as V;
      const adjusted = spec.adjust?.(changed, current.values) ?? changed;
      const moved = Object.keys(adjusted).filter((key) => adjusted[key] !== current.values[key]);
      return { ...current, values: adjusted, touched: new Set([...current.touched, ...moved]) };
    });

  // Only a field that changed counts as left: one that started wrong stays quiet until then.
  const leave = (name: string) =>
    setState((current) =>
      current.touched.has(name) && !current.left.has(name)
        ? { ...current, left: new Set([...current.left, name]) }
        : current,
    );

  const validate = (only?: (issue: FormIssue) => boolean) => {
    setAttempts(attempts + 1);
    setCounts(only === undefined ? {} : { only });
    const found = checkForm(spec, values).issues;
    return only === undefined ? found : found.filter(only);
  };

  const submit = (): FormSubmit<Out> => {
    setAttempts(attempts + 1);
    setCounts({});
    const checked = checkForm(spec, values);
    return "output" in checked
      ? { ok: true, output: checked.output, changedGroups: changedGroups(spec, first, values) }
      : { ok: false };
  };

  return {
    spec,
    values,
    fields,
    issues,
    problems: all,
    valid: all.length === 0,
    change,
    leave,
    submit,
    validate,
    attempts,
    changed: valuesChanged(first, values),
  };
}
