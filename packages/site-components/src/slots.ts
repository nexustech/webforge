import type { NodeDoc } from "@webforge/model";
import type { ComponentLibrary, ComponentRenderProps } from "./component-def.js";
import { countOfType } from "./held-once.js";
import type { SlotComponent } from "./schema.js";

/**
 * How many elements each slot with a `max` holds in `nodes` and below, by `<node id> <slot>`, and,
 * past one, how many of each type its `once` names it holds, by `<node id> <slot> <type>`.
 */
function slotCounts(
  library: ComponentLibrary,
  nodes: readonly NodeDoc[],
  counts: Map<string, number> = new Map(),
): Map<string, number> {
  for (const node of nodes) {
    for (const [name, field] of Object.entries(library.components[node.type]?.fields ?? {})) {
      if (field.kind !== "slot") continue;
      const value = node.props[name];
      const children = Array.isArray(value) ? (value as NodeDoc[]) : [];
      if (field.max !== undefined && children.length > field.max) {
        const key = `${String(node.props.id)} ${name}`;
        counts.set(key, Math.max(counts.get(key) ?? 0, children.length));
      }
      for (const type of field.once ?? []) {
        const held = countOfType(children, type);
        if (held > 1) counts.set(`${String(node.props.id)} ${name} ${type}`, held);
      }
      slotCounts(library, children, counts);
    }
  }
  return counts;
}

/**
 * Whether `nodes`, or the elements in their slots, already hold more in a slot than its `max` (a
 * Columns of five, from an old file). A copy of them is refused like any add that overfills a slot,
 * with a message of its own: there's room where it goes, but it is over the limit itself (#384).
 */
export function holdsOverfullSlot(library: ComponentLibrary, nodes: readonly NodeDoc[]): boolean {
  return slotCounts(library, nodes).size > 0;
}

/**
 * Whether `after`, made from `before` by adding or moving elements, puts more in a slot than its
 * `max` (a Columns' four columns) and than the slot held before. Every way of adding or moving
 * elements refuses such a change: the Add panel, paste, duplicate, and drops on the canvas and in
 * Layers. Only the slots the change fills count, so a slot already over its `max` elsewhere on the
 * page (from an old file) neither blocks nor allows anything else (#375). A new element arriving
 * with a slot over its `max` (a pasted Columns of five) is refused, as its slot held nothing.
 */
export function overfillsSlots(
  library: ComponentLibrary,
  before: readonly NodeDoc[],
  after: readonly NodeDoc[],
): boolean {
  const held = slotCounts(library, before);
  for (const [slot, count] of slotCounts(library, after)) {
    if (count > (held.get(slot) ?? 0)) return true;
  }
  return false;
}

const EmptySlot: SlotComponent = () => null;

/** The slot component for `name`, or one that renders nothing. */
export function slotComponent(props: ComponentRenderProps, name: string): SlotComponent {
  return props.slots[name] ?? EmptySlot;
}
