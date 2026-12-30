// The values a component is drawn with for its check (C8, #2166): nobody has placed one yet.
import type { FieldData, ProblemWhen } from "@webforge/model";
import { type DrawnFields, drawnValues } from "./drawn-values.js";

type Values = Readonly<Record<string, unknown>>;
type Fields = Readonly<Record<string, FieldData>>;

/** One draw of a component's check. */
export type TriedDraw = {
  /** What's different from a new one; undefined for one as it starts. */
  readonly when?: ProblemWhen;
  /** Its fields' values, as a placed element holds them. */
  readonly props: Values;
};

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
      return { kind: "url", href: "https://example.com" };
    case "list": {
      const items = Array.isArray(given) && given.length > 0 ? given : [{ id: "1" }];
      return items.map((item: Values) => ({
        ...turnedAll(field.fields, { ...field.defaults, ...item }),
        id: item.id,
      }));
    }
    default:
      return given;
  }
}

const turnedAll = (fields: Fields, values: Values): Values =>
  Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [name, turned(field, values[name])]),
  );

/** `field`'s value, `given` as it starts, with nothing in it, where a person can empty it. */
function emptied(field: FieldData, given: unknown): unknown {
  if (field.kind === "list") return [];
  if (field.kind === "text" || field.kind === "richtext") return "";
  return field.kind === "media" || field.kind === "link" ? undefined : given;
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
    return !seen.has(drawn) && seen.add(drawn) !== undefined;
  });
}
