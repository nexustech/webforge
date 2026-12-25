import type { SnapshotComponent } from "@webforge/model";
import type { ComponentDef, ComponentLibrary } from "./component-def.js";
import { kindIn } from "./component-facts.js";
import { withComponents } from "./define.js";
import { ownDrawingElement } from "./own-drawing.js";
import type { FieldDef } from "./schema.js";
import { storedDataOf } from "./stored-data.js";

/**
 * One of the site's own components (C1, ADR 0028) as the list holds it: its name, place, group,
 * fields and defaults from its descriptor, read without running its code (point 4). A default its
 * field can't hold is left out, so a new one starts from the field's own empty value. Its `render`
 * writes what the hidden view drew for the element (`RenderContext.drawing`, C4), cleaned, and
 * nothing without a drawing.
 */
function storedComponentDef(component: SnapshotComponent): ComponentDef {
  const data = storedDataOf(component);
  return {
    ...data,
    // The descriptor's schema gave each kind what a FieldDef of that kind has, and JSON holds no
    // `undefined`, which is all the two types differ by.
    fields: data.fields as unknown as Record<string, FieldDef>,
    render: ({ id, context }) =>
      ownDrawingElement(context.drawing?.(id), component.descriptor.place === "section"),
    stored: { id: component.id, contract: component.contract },
  };
}

/**
 * Whether a build can draw an element of `type` with `library`: one of its components, and not a
 * site's own component, which a build leaves out, saying so, until C5 (#2163) draws them there. The
 * canvas draws those already (`RenderContext.drawing`) without asking this; its spare height does
 * ask (`spare-height.ts`), so it passes over their sections until then.
 */
export function drawableIn(library: ComponentLibrary, type: string): boolean {
  const def = kindIn(library.components, type);
  return def !== undefined && isDrawn(def);
}

/** Whether a build draws `def`: not one of the site's own components, until C5. See {@link drawableIn}. */
export const isDrawn = (def: ComponentDef): boolean => def.stored === undefined;

/**
 * `library` with the site's own `components` too (C1): a new list, each slot that accepts a place
 * taking those of its place, named (`key`) by what a build of it depends on. No build draws
 * them yet, so that is each one's id and its name, which a build's report gives for one left out (the
 * page cache keeps a page's report under the key); C5 (#2163) adds a hash of the HTML each draws.
 */
export function withStoredComponents(
  library: ComponentLibrary,
  components: readonly SnapshotComponent[],
): ComponentLibrary {
  const added = Object.fromEntries(
    components.map((component) => [component.type, storedComponentDef(component)]),
  );
  const named = components
    .map((component) => [component.id, component.descriptor.label] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { ...withComponents(library, added), key: `own:${JSON.stringify(named)}` };
}
