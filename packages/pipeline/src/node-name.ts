import type { Expression, PrivateIdentifier } from "acorn";

/** The name a property is read by, where the code itself says it: `a.b`, `a["b"]`, `` a[`b`] ``. */
export function nameOf(key: Expression | PrivateIdentifier, computed: boolean): string | undefined {
  if (key.type === "Identifier") return computed ? undefined : key.name;
  if (key.type === "Literal") return typeof key.value === "string" ? key.value : undefined;
  if (key.type !== "TemplateLiteral" || key.expressions.length > 0) return undefined;
  return key.quasis[0]?.value.cooked ?? undefined;
}
