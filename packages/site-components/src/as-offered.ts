import { mapDevices } from "@webforge/model";
import type { FieldDef } from "./schema.js";

/**
 * `value` of `field` as it's drawn with `values`, the item's own: itself, or for a choice not offered
 * with them (`offered`) the first one that is; on each device, where it's set per device.
 */
export function asOffered(
  field: FieldDef | undefined,
  value: unknown,
  values: Readonly<Record<string, unknown>>,
): unknown {
  const offered = field?.kind === "select" ? field.offered?.(values) : undefined;
  if (offered === undefined) return value;
  return mapDevices(value, (one) =>
    typeof one === "string" && offered.includes(one) ? one : offered[0],
  );
}
