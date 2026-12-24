// A slot that `accepts` a place holds every component of that place (ADR 0005), worked out once
// here for both the editor's list (`createLibrary`) and the catalogue as data (`catalogueWith`),
// so the two agree. No React: the catalogue loads without it (4.8).

/** What {@link withPlacedSlots} reads of a field: a slot's place, and what it allows. */
type SlotLike = {
  readonly kind: string;
  readonly accepts?: string | undefined;
  readonly allow?: readonly string[] | undefined;
};

/** What {@link withPlacedSlots} reads of a component: its place ("element" unset) and fields. */
type Placed<Field extends SlotLike> = {
  readonly place?: string | undefined;
  readonly fields: Readonly<Record<string, Field>>;
};

/**
 * `components` with each slot that accepts a place allowing every component of that place, in
 * their order: those added later included, without listing them.
 */
export function withPlacedSlots<Field extends SlotLike, Component extends Placed<Field>>(
  components: Readonly<Record<string, Component>>,
): Record<string, Component> {
  const entries = Object.entries(components);
  const placed = (place: string) =>
    entries.filter(([, component]) => (component.place ?? "element") === place).map(([t]) => t);
  return Object.fromEntries(
    entries.map(([type, component]) => {
      const fields = Object.fromEntries(
        Object.entries(component.fields).map(([name, field]) => [
          name,
          field.kind === "slot" && field.accepts !== undefined
            ? { ...field, allow: placed(field.accepts) }
            : field,
        ]),
      );
      // Only a slot's `allow` changed, which every slot of either kind of component may have.
      return [type, { ...component, fields } as Component];
    }),
  );
}
