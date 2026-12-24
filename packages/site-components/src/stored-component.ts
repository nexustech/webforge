import type { SnapshotComponent } from "@webforge/model";
import type { ComponentDef, ComponentLibrary } from "./component-def.js";
import { kindIn } from "./component-facts.js";
import { withComponents } from "./define.js";
import type { FieldDef } from "./schema.js";
import { storedDataOf } from "./stored-data.js";

/**
 * One of the site's own components (C1, ADR 0028) as the list holds it: its name, place, group,
 * fields and defaults from its descriptor, read without running its code (point 4). A default its
 * field can't hold is left out, so a new one starts from the field's own empty value. Nothing draws
 * it yet: `render` draws nothing, and {@link drawableIn} says so until C4 draws it.
 */
function storedComponentDef(component: SnapshotComponent): ComponentDef {
  const data = storedDataOf(component);
  return {
    ...data,
    // The descriptor's schema gave each kind what a FieldDef of that kind has, and JSON holds no
    // `undefined`, which is all the two types differ by.
    fields: data.fields as unknown as Record<string, FieldDef>,
    render: () => null,
    stored: { id: component.id, contract: component.contract },
  };
}

/**
 * Whether `library` can draw an element of `type`: one of its components, and not a site's own
 * component that isn't drawn yet (C1; C4 draws them). The canvas shows a notice for one it can't,
 * and a build leaves it out, saying so.
 */
export function drawableIn(library: ComponentLibrary, type: string): boolean {
  const def = kindIn(library.components, type);
  return def !== undefined && def.stored === undefined;
}

/**
 * `library` with the site's own `components` too (C1): a new list, each slot that accepts a place
 * taking those of its place, named by their ids (`key`). Nothing draws them yet, so their ids alone
 * tell two lists apart; C2 (#2160) adds a hash of each one's source.
 */
export function withStoredComponents(
  library: ComponentLibrary,
  components: readonly SnapshotComponent[],
): ComponentLibrary {
  const added = Object.fromEntries(
    components.map((component) => [component.type, storedComponentDef(component)]),
  );
  const ids = components.map((component) => component.id).sort();
  return { ...withComponents(library, added), key: `own:${ids.join(",")}` };
}
