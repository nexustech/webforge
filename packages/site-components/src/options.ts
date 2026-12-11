import { type ComponentMessageKey, t } from "@webforge/i18n/components";

/**
 * A field's options from its values, each labelled by the key `prefix` + value (#1975):
 * `optionsOf("field.look.size.", SIZES)`. The prefix ends in a dot, which is how `pnpm ui-strings`
 * counts the keys it starts as read (#1976), and every key it makes must be in the catalogue, or
 * the call doesn't compile.
 */
export function optionsOf<const Prefix extends `${string}.`, const Value extends string>(
  prefix: Prefix,
  values: readonly Value[] & (`${Prefix}${Value}` extends ComponentMessageKey ? unknown : never),
): { label: string; value: Value }[] {
  return values.map((value) => ({ label: t(labelKey(prefix, value)), value }));
}

/** `prefix` + `value` as the catalogue's key, which {@link optionsOf}'s type has checked. */
function labelKey(prefix: string, value: string): ComponentMessageKey {
  return `${prefix}${value}` as ComponentMessageKey;
}
