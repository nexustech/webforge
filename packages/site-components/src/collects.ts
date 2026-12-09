/**
 * What a component collects from a visitor (#1643), which Site Check finds forms by, never by the
 * component's name: a message, posted through Site Settings' form service (a Contact form, a
 * Form), or a sign-up, an email address posted to the person's own service's address in
 * `addressField` (a Newsletter). With `when`, only while those fields have those values (the
 * Hero's sign-up only with "Email sign-up", #1637).
 */
export type Collects =
  | {
      readonly what: "message";
      readonly when?: { readonly [field: string]: string | boolean | undefined } | undefined;
    }
  | {
      readonly what: "signup";
      /** The field holding the address the sign-up posts to. */
      readonly addressField: string;
      readonly when?: { readonly [field: string]: string | boolean | undefined } | undefined;
    };

/**
 * What a component with `collects` collects with `values`: its declaration while each field in
 * `when` has its value, a field not set counting as `defaults` has it, the component's default
 * from the catalogue; none otherwise. React-free, so Site Check reads it from the catalogue as
 * data.
 */
export function collectsOf(
  collects: Collects | undefined,
  values: Readonly<Record<string, unknown>>,
  defaults: Readonly<Record<string, unknown>> = {},
): Collects | undefined {
  if (collects === undefined) return undefined;
  for (const [field, value] of Object.entries(collects.when ?? {})) {
    if (value === undefined) continue;
    const set = Object.hasOwn(values, field) ? values[field] : undefined;
    if ((set === undefined ? defaults[field] : set) !== value) return undefined;
  }
  return collects;
}
