import { type ComponentType, createElement, type ReactElement, type ReactNode } from "react";
import { definitionOf } from "./definition.js";
import { isPlacedKind, placedOf } from "./placed.js";
import { type Note, watchedAll } from "./watched.js";

export { type Missing, watchedHelpers } from "./watched.js";

// How the hidden view (ADR 0028 point 2) reads a component: `@webforge/component/host`. Only the
// view loads it, and never gives it to a component. It must be the same copy of this package that
// components `require`, as what they define is kept in memory here.

/** Values by name. */
type Named = Readonly<Record<string, unknown>>;

/** A component read from its module's default export. */
type ReadComponent = {
  /**
   * What it says of itself: all of its definition but `render`, as someone else's code wrote it, so
   * main checks it (`definedDescriptorSchema`) before anything is kept.
   */
  readonly descriptor: Named;
  /**
   * Draws it with `values`. It takes for granted that main took the descriptor, and that they're
   * its fields' own, one for each, that each field allows: main makes them so before they're sent.
   * Rich text, a picture and a link, in a list's item too, come as whether there is one, and that's
   * all a component learns of them: they're put in after the draw (ADR 0028 point 7).
   * `render` is called as a React component, so hooks work.
   */
  readonly draw: (values: Named) => ReactElement;
  /** As `draw`, for a component's check only: `note` hears of each field it reads that isn't there. */
  readonly drawWatched: (values: Named, note: Note) => ReactElement;
};

const isNamed = (value: unknown): value is Named => typeof value === "object" && value !== null;

/** What a field needs to be drawn: its kind, and a list's items' fields. */
type DrawnField = {
  readonly kind: string;
  readonly fields?: Readonly<Record<string, DrawnField>>;
};

/**
 * `values`, of `fields`, as a component gets them: its places in place of whether there's a value.
 * `placeOf` names a field's place: a field of the component's own by its name, and one in a list's
 * item `list/item/field`, the item's id encoded, as site-components' `valueByPlace` reads it.
 */
function placedIn(
  fields: Readonly<Record<string, DrawnField>>,
  values: Named,
  placeOf: (name: string) => string,
): Named {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => {
      const field = fields[name];
      if (isPlacedKind(field?.kind)) {
        return [name, value === true ? placedOf(field.kind, placeOf(name)) : undefined];
      }
      const inItems = field?.fields;
      if (inItems === undefined || !Array.isArray(value)) return [name, value];
      return [
        name,
        value.map((item: Named) =>
          placedIn(
            inItems,
            item,
            (each) => `${name}/${encodeURIComponent(String(item.id))}/${each}`,
          ),
        ),
      ];
    }),
  );
}

/**
 * The component `exported`, a module's default export, is; or undefined for anything
 * `defineCustomComponent` didn't return, and for one with nothing to draw it.
 */
export function readComponent(exported: unknown): ReadComponent | undefined {
  const definition = definitionOf(exported);
  if (!isNamed(definition)) return undefined;
  const { render, ...descriptor } = definition;
  if (typeof render !== "function") return undefined;
  // Read only as it's drawn, once main has checked it.
  const fields = descriptor.fields as Readonly<Record<string, DrawnField>>;
  const placed = (values: Named) => placedIn(fields, values, (name) => name);
  return {
    descriptor,
    draw: (values) => createElement(render as ComponentType<Named>, placed(values)),
    drawWatched: (values, note) => {
      const watched = watchedAll(placed(values), note);
      // Called from a component, not made one: React gives one a copy of its values.
      return createElement(() => (render as (values: Named) => ReactNode)(watched));
    },
  };
}
