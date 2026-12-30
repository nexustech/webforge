// The values a component is drawn with for its check (C8, #2166): nobody has placed one yet.
import type { FieldData, ProblemWhen } from "@webforge/model";
import type { DEFINED_FIELD_OPTIONS } from "./defined-descriptor.js";
import { type DrawnFields, drawnValues } from "./drawn-values.js";
import { SAMPLE_LINK } from "./field-values.js";

type Values = Readonly<Record<string, unknown>>;
type Fields = Readonly<Record<string, FieldData>>;

/** One draw of a component's check. */
export type TriedDraw = {
  /** What's different from a new one; undefined for one as it starts. */
  readonly when?: ProblemWhen;
  /** Its fields' values, as a placed element holds them. */
  readonly props: Values;
};

/** `given`, for a field of a `kind` no component has: one it gains doesn't compile until it's told of. */
const untouched = (
  _kind: Exclude<FieldData["kind"], keyof typeof DEFINED_FIELD_OPTIONS>,
  given: unknown,
) => given;

/** `field`'s value, `given` as it starts, with what it can hide shown: all chosen, each switch turned. */
function turned(field: FieldData, given: unknown): unknown {
  switch (field.kind) {
    case "toggle":
      return given !== true;
    case "select":
      return field.options.at(-1)?.value;
    case "slider":
      return field.steps.at(-1)?.value;
    case "text":
      if (given !== "") return given;
      return field.inputType === "date" ? "2026-01-01" : "Text";
    case "richtext":
      return given === "" || given === undefined ? "<p>Text</p>" : given;
    // Of these, a component learns only that there is one.
    case "media":
      return { mediaId: "picture" };
    case "link":
      return SAMPLE_LINK;
    case "list": {
      const items = Array.isArray(given) && given.length > 0 ? given : [{ id: "1" }];
      return items.map((item: Values) => ({
        ...turnedAll(field.fields, { ...field.defaults, ...item }),
        id: item.id,
      }));
    }
    default:
      return untouched(field.kind, given);
  }
}

const turnedAll = (fields: Fields, values: Values): Values =>
  Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [name, turned(field, values[name])]),
  );

/** `field`'s value, `given` as it starts, with nothing in it, where a person can empty it. */
function emptied(field: FieldData, given: unknown): unknown {
  switch (field.kind) {
    case "list":
      return [];
    case "text":
    case "richtext":
      return "";
    case "media":
    case "link":
      return undefined;
    case "toggle":
    case "select":
    case "slider":
      return given;
    default:
      return untouched(field.kind, given);
  }
}

/**
 * What the component `def` is drawn with for its check, a mistake only one of them shows included:
 * as it starts; with every picture, link and text there, each switch the other way and each choice
 * its last; and with its lists and texts empty. One it would be drawn the same with as one before
 * is left out.
 */
export function triedDraws(def: DrawnFields): readonly TriedDraw[] {
  const { fields, defaults } = def;
  const draws: readonly TriedDraw[] = [
    { props: defaults },
    { when: "turned", props: turnedAll(fields, defaults) },
    {
      when: "emptied",
      props: Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [name, emptied(field, defaults[name])]),
      ),
    },
  ];
  const seen = new Set<string>();
  return draws.filter(({ props }) => {
    const drawn = JSON.stringify(drawnValues(def, props));
    if (seen.has(drawn)) return false;
    seen.add(drawn);
    return true;
  });
}
