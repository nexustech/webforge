import { components } from "./en/components/index.js";
import { en } from "./en.js";
import {
  asDisabledReason,
  type ComponentDisabledReasonKey,
  type DisabledReasonText,
} from "./reasons.js";
import {
  lookups,
  type ParamsArgIn,
  type ParamsIn,
  type PluralKeyIn,
  type PluralParamsIn,
} from "./translate.js";

/**
 * The whole English catalogue: the app's own words and the site components' (their fields,
 * starter content and the site's labels). The editor and the export worker read it; main reads
 * only its own (`@webforge/i18n/main`), so its start-up doesn't load these (#1150, #1317).
 */
const catalogue = { ...en, ...components };

/** A key of the whole English catalogue, the site components' words included. */
export type ComponentMessageKey = keyof typeof catalogue;

/** {@link ParamsIn} for the whole catalogue. */
export type ComponentParamsOf<K extends ComponentMessageKey> = ParamsIn<typeof catalogue, K>;

/** {@link ParamsArgIn} for the whole catalogue. */
export type ComponentParamsArg<K extends ComponentMessageKey> = ParamsArgIn<typeof catalogue, K>;

/** {@link PluralKeyIn} for the whole catalogue. */
export type ComponentPluralKey = PluralKeyIn<typeof catalogue>;

const all = lookups(catalogue);

/**
 * `@webforge/i18n`'s `t`, for any key of the whole catalogue, the site components' included.
 *
 * @example t("field.heading") // "Heading"
 */
export function t<K extends ComponentMessageKey>(
  key: K,
  ...[params]: ComponentParamsArg<K>
): string {
  return all.t(key, params);
}

/**
 * A field's or a list's options from its values, each labelled by the key `prefix` + value (#1975,
 * #2578): `optionsOf("field.look.size.", SIZES)`. A value may be a number, as a font weight is
 * (#2586). The prefix ends in a dot, which is how
 * `pnpm ui-strings` counts the keys it starts as read (#1976), and every key it makes must be in
 * the catalogue, the editor's words or the site components', or the call doesn't compile.
 */
export function optionsOf<const Prefix extends `${string}.`, const Value extends string | number>(
  prefix: Prefix,
  values: readonly Value[] & (`${Prefix}${Value}` extends ComponentMessageKey ? unknown : never),
): { label: string; value: Value }[] {
  return values.map((value) => ({ label: t(labelKey(prefix, value)), value }));
}

/** `prefix` + `value` as the catalogue's key, which {@link optionsOf}'s type has checked. */
function labelKey(prefix: string, value: string | number): ComponentMessageKey {
  return `${prefix}${value}` as ComponentMessageKey;
}

/** `@webforge/i18n`'s `template`, for any key of the whole catalogue. */
export function template(key: ComponentMessageKey): string {
  return all.template(key);
}

/** Whether `key` is in the whole catalogue, the site components' words included. */
export function isComponentMessageKey(key: string): key is ComponentMessageKey {
  return all.has(key);
}

/** `@webforge/i18n`'s `plural`, for any key of the whole catalogue. */
export function plural<B extends ComponentPluralKey>(
  base: B,
  count: number,
  ...[params]: PluralParamsIn<typeof catalogue, B>
): string {
  return all.plural(base, count, params);
}

/** The whole catalogue, for the site's English labels (`./site-text.js`). */
export const english: Readonly<Record<ComponentMessageKey, string>> = catalogue;

/**
 * `@webforge/i18n`'s `reason`, for a site component's reason (the colour field's): why a control is
 * off, from {@link ComponentDisabledReasonKey}'s keys only (UR-11, #1796).
 */
export function componentReason<K extends ComponentDisabledReasonKey>(
  key: K,
  ...params: ComponentParamsArg<K>
): DisabledReasonText {
  return asDisabledReason(t(key, ...params));
}
