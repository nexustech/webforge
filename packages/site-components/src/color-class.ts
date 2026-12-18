import { formatColorRef, parseColorRef } from "@webforge/model";

/**
 * The class that gives an element the colour a colour field stores (1.37, ADR 0009): `prefix` and
 * the colour ref, `text-primary-300/80` or `bg-[#1f6feb]/50`. None for `default` (the element's
 * own colour) or anything that isn't a colour ref, so nothing else can reach a class.
 */
export function colorClass(
  prefix: "text" | "bg" | "border" | "from" | "to",
  value: unknown,
): string {
  if (typeof value !== "string" || value === "default") return "";
  const parsed = parseColorRef(value);
  return parsed === undefined ? "" : `${prefix}-${formatColorRef(parsed)}`;
}
