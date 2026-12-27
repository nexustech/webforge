import type { SnapshotComponent } from "@webforge/model";
import type { ComponentDef, ComponentLibrary } from "./component-def.js";
import { withComponents } from "./define.js";
import { filledDrawing, ownDrawingElement } from "./own-drawing.js";
import type { FieldDef } from "./schema.js";
import { type DrawingsOf, leftOutOf, storedDataOf } from "./stored-data.js";

/**
 * One of the site's own components (C1, ADR 0028) as the list holds it: its name, place, group,
 * fields and defaults from its descriptor, read without running its code (point 4). A default its
 * field can't hold is left out, so a new one starts from the field's own empty value. Its `render`
 * writes what the hidden view drew for the element (`RenderContext.drawing`, C4, or a
 * build's `drawings`, C5), cleaned and with
 * its pictures, links and rich text put in, and nothing without a drawing. The element's rich text
 * comes to it as it's stored, not as an editor or an element.
 */
function storedComponentDef(component: SnapshotComponent, drawings?: DrawingsOf): ComponentDef {
  const stored = storedDataOf(component);
  const drawingOf = drawings?.(component);
  // The descriptor's schema gave each kind what a FieldDef of that kind has, and JSON holds no
  // `undefined`, which is all the two types differ by.
  const data = { ...stored, fields: stored.fields as unknown as Record<string, FieldDef> };
  return {
    ...data,
    render: ({ id, values, context }) => {
      const drawn =
        drawingOf === undefined ? context : { ...context, drawing: () => drawingOf(values) };
      return ownDrawingElement(
        filledDrawing(data, { id, values, context: drawn }),
        data.place === "section",
      );
    },
    stored: {
      id: component.id,
      contract: component.contract,
      ...(drawingOf === undefined ? {} : { drawingOf }),
    },
    ...(drawingOf === undefined ? {} : { leftOut: leftOutOf(stored, drawingOf) }),
  };
}

/**
 * `library` with the site's own `components` too (C1): a new list, each slot that accepts a place
 * taking those of its place, named (`key`) by what a page is drawn with besides its own elements
 * and what they drew: each one's fields and defaults. `drawings` is what they drew, for a build or
 * for Site Check (C5, #2163); the canvas has its own (`RenderContext.drawing`).
 */
export function withStoredComponents(
  library: ComponentLibrary,
  components: readonly SnapshotComponent[],
  drawings?: DrawingsOf,
): ComponentLibrary {
  const added = Object.fromEntries(
    components.map((component) => [component.type, storedComponentDef(component, drawings)]),
  );
  const named = components
    .map((component) => [component.id, component.descriptor] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { ...withComponents(library, added), key: `own:${JSON.stringify(named)}` };
}
