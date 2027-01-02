import { type DisabledReasonText, pluralReason, t } from "@webforge/i18n";
import { isEmptyValue, sameJson } from "@webforge/model";
import { useState } from "react";
import type { FieldKind, FieldSpec, ListChange, ListItem } from "../edit/field-spec.js";
import type { FormActions, FormField, FormIssue, FormSpec, FormValues } from "./form-spec.js";

/** What a Save changes: the groups whose fields changed, and the names of the values that did. */
export type FormChanged = {
  readonly groups: readonly string[];
  /**
   * The values that differ from those the form opened with, by name ({@link changedValues}): what the
   * person changed, so a save can leave the rest as it is now, which may be newer (#3126).
   */
  readonly fields: ReadonlySet<string>;
  /** The values the form opened with. */
  readonly opened: FormValues;
};

/** What saving a form gives: the checked value and what changed, or nothing. */
export type FormSubmit<Out> =
  | { readonly ok: true; readonly output: Out; readonly changed: FormChanged }
  | { readonly ok: false };

/** A form being edited: its spec, values, fields and problems, and what changes and saves it. */
export type FormState<V extends FormValues, Out> = Pick<FormActions, "validate"> & {
  readonly spec: FormSpec<V, Out>;
  readonly values: V;
  readonly fields: readonly FormField[];
  /**
   * The problems to show now (UR-3, #1756): those of the fields the person has changed and then
   * left, a list item's field included (#2617), as they are now, so each clears as it's
   * corrected; after a Save, all of them, and after a `validate`, those it counts. Never one on a
   * key of a field still being typed in, nor one of a field that started wrong and hasn't been
   * changed.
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
  /**
   * The focus has left field `name` of item `id` in list `list` (UR-3, #2617): once the item is new
   * or that field has been changed, the field's problems show from now on, and those of its item.
   */
  readonly leaveItem: (list: string, id: string, name: string) => void;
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

/**
 * The most characters a text may have, when `issue` is a schema's "too long" (zod's `too_big` on a
 * string, #2231). Only a string's: a list's most items or a number's largest is never a text too
 * long. Read from the issue as the schema gave it, so the limit is the schema's own.
 */
function maxLengthOf(issue: object): number | undefined {
  if (!("code" in issue) || issue.code !== "too_big") return undefined;
  if (!("origin" in issue) || issue.origin !== "string") return undefined;
  return "maximum" in issue && typeof issue.maximum === "number" ? issue.maximum : undefined;
}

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
    ...(result.issues ?? []).map((issue) => {
      const maxLength = maxLengthOf(issue);
      return {
        path: keysOf(issue.path),
        message: issue.message,
        ...(maxLength === undefined ? {} : { maxLength }),
      };
    }),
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
  // Emptied, its value is an empty paragraph, which no form's check takes for nothing.
  richtext: false,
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
  block: false,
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
  const said = optionalAsSaid(field);
  if (said !== undefined) return said;
  const empty = values[field.name] === "";
  const issues = empty ? problems : checkForm(spec, { ...values, [field.name]: "" } as V).issues;
  return issueOf(field, issues) === undefined;
}

/**
 * Whether `field` may be left empty as far as the field itself says ({@link optionalOf}): `true` or
 * `false`, or `undefined` when only its form's checks can tell. A list's item fields are held to
 * the same rules (#2230).
 */
export function optionalAsSaid(
  field: FieldSpec & { readonly disabled?: boolean; readonly optional?: boolean },
): boolean | undefined {
  // A field that can't be changed isn't one to leave empty or fill in.
  if (field.disabled === true) return false;
  if (field.optional !== undefined) return field.optional;
  if (!EMPTIABLE[field.kind as FieldKind]) return false;
  if (field.kind === "text" && field.validate?.("") !== undefined) return false;
  return undefined;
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

/** The position of the item of `field`, a list, that `path` is in or at; undefined outside them. */
function itemIndexOf(field: FormField, path: readonly PropertyKey[]): number | undefined {
  if (field.kind !== "list") return undefined;
  const own = fieldKeys(field);
  const index = path[own.length];
  return typeof index === "number" && own.every((part, at) => String(path[at]) === part)
    ? index
    : undefined;
}

/** An item's field that a problem's path names: the item's position, the field's name and label. */
type ItemFieldAt = { readonly index: number; readonly name: string; readonly label: string };

/**
 * The item field of `field`, a list, that `path` names: `social.profiles.2.url` is the third
 * item's `url`. A path about the item itself (`allowedExternalUrls.0`, a list of plain values,
 * #2612) names its field when it has only one; an item of several fields doesn't say which, so
 * it names none. Undefined too for a path outside the list, about the list itself, or at a field
 * an item doesn't have: such a problem in an item is the item's own ({@link itemOwnIssuesOf}).
 * One reading, for the field that shows a problem and the Save that names it (#2231).
 */
export function itemFieldAt(
  field: FormField,
  path: readonly PropertyKey[],
): ItemFieldAt | undefined {
  const index = itemIndexOf(field, path);
  if (index === undefined || field.kind !== "list") return undefined;
  const name = path[fieldKeys(field).length + 1];
  const [only, ...others] = field.itemFields;
  const sub =
    name === undefined
      ? others.length === 0
        ? only
        : undefined
      : field.itemFields.find((each) => each.name === String(name));
  return sub === undefined ? undefined : { index, name: sub.name, label: sub.label };
}

/**
 * A list field's problems by item, as its renderer shows them: by the item's id, then the field's
 * name ({@link itemFieldAt}). Its first problem each; a field's own before one about its item.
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
    const at = itemFieldAt(field, issue.path);
    const item = at === undefined ? undefined : items[at.index];
    if (at === undefined || item === undefined) continue;
    const byField = found[item.id] ?? {};
    // An item's empty field names itself too, as a form's does.
    byField[at.name] ??= namingField(issue.message, at.label);
    found[item.id] = byField;
  }
  return found;
}

/**
 * The item of `items` that a problem's path is about as a whole, in `field`, a list: in the item,
 * at none of its fields ({@link itemFieldAt}), as hours that overlap the ones above are (#2629).
 */
function wholeItemAt(
  field: FormField,
  items: readonly ListItem[],
  path: readonly PropertyKey[],
): ListItem | undefined {
  const index = itemIndexOf(field, path);
  return index === undefined || itemFieldAt(field, path) !== undefined ? undefined : items[index];
}

/**
 * A list field's problems about whole items, by the item's id, its first each: the list marks the
 * item's row and says it there, so a Save's "Fix the ones marked" has the row to point at (#2629).
 * Kept by the id the item has now, so one moved or another removed keeps its problem.
 */
export function itemOwnIssuesOf(
  field: FormField,
  items: readonly ListItem[],
  issues: readonly FormIssue[],
): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const issue of issues) {
    const item = wholeItemAt(field, items, issue.path);
    if (item !== undefined) found[item.id] ??= issue.message;
  }
  return found;
}

/**
 * Why a held Save is off when the first of `values`' `problems` is a text too long (#2231):
 * "“Name” is too long: shorten it to 40 characters or fewer.", from the schema's limit and the
 * label of the field it's about, or of a list item's field (`devices.0.name`). Said here once, for
 * every form that holds Save, before its own `holdSave`. Undefined when no field of the form names
 * the text, so the form's `holdSave` says why: none of the forms that hold Save has such a text.
 */
export function heldTooLong<V extends FormValues>(
  spec: FormSpec<V, unknown>,
  values: V,
  problems: readonly FormIssue[],
): DisabledReasonText | undefined {
  const first = problems[0];
  if (first?.maxLength === undefined) return undefined;
  const field = fieldsOf(spec, values).find((each) => concerns(each, first));
  // In a list, the item's field, read as the list reads it to show the problem there.
  const label = field?.kind === "list" ? itemFieldAt(field, first.path)?.label : field?.label;
  return label === undefined
    ? undefined
    : pluralReason("form.held.tooLong", first.maxLength, { label });
}

/**
 * Whether `field` shows `issue`: as its own, or in an item it holds, at the item's field
 * ({@link itemFieldAt}) or on the item's row ({@link itemOwnIssuesOf}).
 */
function shows(field: FormField, values: FormValues, issue: FormIssue): boolean {
  if (issueOf(field, [issue]) !== undefined) return true;
  const index = itemIndexOf(field, issue.path);
  return index !== undefined && itemsOf(values[field.name])[index] !== undefined;
}

/** How an item field the focus has left is kept: by its list, its item's id and its name. */
const itemFieldKey = (list: string, id: string, name: string) => JSON.stringify([list, id, name]);

/**
 * Whether `issue` is about an item of `field`, a list, whose field it names has been left
 * (`leftItems`, #2617). One about the whole item, or a field it doesn't have, counts once any of
 * the item's fields has been: it shows on the item's row ({@link itemOwnIssuesOf}).
 */
function itemLeft(
  field: FormField,
  values: FormValues,
  leftItems: ReadonlySet<string>,
  issue: FormIssue,
): boolean {
  const index = itemIndexOf(field, issue.path);
  const item = index === undefined ? undefined : itemsOf(values[field.name])[index];
  if (item === undefined || field.kind !== "list") return false;
  const at = itemFieldAt(field, issue.path);
  const names = at === undefined ? field.itemFields.map((sub) => sub.name) : [at.name];
  return names.some((name) => leftItems.has(itemFieldKey(field.name, item.id, name)));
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

/**
 * The names of the values that differ between `before` and `after` (#1439): a field typed in and
 * emptied again, or a list added to and emptied again, is the same as one never touched.
 */
function changedValues(before: FormValues, after: FormValues): ReadonlySet<string> {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return new Set(
    [...keys].filter((key) => {
      const was = before[key];
      const now = after[key];
      return !(isEmptyValue(was) && isEmptyValue(now)) && !sameJson(was, now);
    }),
  );
}

/** Whether any value differs between `before` and `after`, as {@link changedValues} says. */
export const valuesChanged = (before: FormValues, after: FormValues): boolean =>
  changedValues(before, after).size > 0;

/** Edits a form of `spec`, starting from `initial` (2.21): its values, problems and Save. */
export function useForm<V extends FormValues, Out>(
  spec: FormSpec<V, Out>,
  initial: V,
): FormState<V, Out> {
  // `touched`: the fields whose value changed; `left`: those of them the focus has since left.
  // `leftItems`: the list items' fields left once changed, or in an item added
  // ({@link itemFieldKey}).
  const [{ values, left, leftItems }, setState] = useState({
    values: initial,
    touched: new Set<string>(),
    left: new Set<string>(),
    leftItems: new Set<string>(),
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
          fields.some(
            (field) =>
              (left.has(field.name) && issueOf(field, [issue]) !== undefined) ||
              itemLeft(field, values, leftItems, issue),
          ),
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

  // An item field counts as left in an item added since the form opened, whatever it holds: its
  // empty fields aren't changed, but it is the person's (#2617). In an item it opened with, only
  // once the field differs from how it opened, found by the item's id, so a move changes nothing.
  const leaveItem = (list: string, id: string, name: string) =>
    setState((current) => {
      const key = itemFieldKey(list, id, name);
      const now = itemsOf(current.values[list]).find((item) => item.id === id);
      if (current.leftItems.has(key) || now === undefined) return current;
      const was = itemsOf(first[list]).find((item) => item.id === id);
      const changed =
        was === undefined ||
        (!(isEmptyValue(was[name]) && isEmptyValue(now[name])) && !sameJson(was[name], now[name]));
      return changed ? { ...current, leftItems: new Set([...current.leftItems, key]) } : current;
    });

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
      ? {
          ok: true,
          output: checked.output,
          changed: {
            groups: changedGroups(spec, first, values),
            fields: changedValues(first, values),
            opened: first,
          },
        }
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
    leaveItem,
    submit,
    validate,
    attempts,
    changed: valuesChanged(first, values),
  };
}
