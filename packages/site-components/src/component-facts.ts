/** The facts of the business, from Site Settings, that a component can show on a page. */
export const BUSINESS_FACTS = [
  "hours",
  "contact.address",
  "contact.phone",
  "contact.email",
] as const;

/** One of {@link BUSINESS_FACTS}. */
export type BusinessFact = (typeof BUSINESS_FACTS)[number];

/**
 * Which of Site Settings' business facts a component shows (#1995), by its own fields, which the
 * export's structured data reads, never the component's name (only what a page shows goes in its
 * structured data): each `fact`, unless the switch in `off` is turned off (`false`), or the field
 * in `ownField` holds a value of its own, which the component shows in its place. A custom
 * component can declare it as the library's do.
 */
export type ShowsBusiness = readonly {
  readonly fact: BusinessFact;
  readonly off?: string | undefined;
  readonly ownField?: string | undefined;
}[];

/**
 * The business facts a component that declares `shows` shows with `values`, its fields as set:
 * none for a component that declares none. React-free, so the pipeline reads it as data.
 */
export function businessShownBy(
  shows: ShowsBusiness | undefined,
  values: Readonly<Record<string, unknown>>,
): BusinessFact[] {
  const hasOwnValue = (field: string) => {
    const value = own(values, field);
    return typeof value === "string" && value.trim() !== "";
  };
  return (shows ?? [])
    .filter(
      ({ off, ownField }) =>
        (off === undefined || own(values, off) !== false) &&
        (ownField === undefined || !hasOwnValue(ownField)),
    )
    .map(({ fact }) => fact);
}

/** What a kind of component declares that the functions here read (#1995). */
type Declared = {
  readonly ownCode?: { readonly field: string } | undefined;
  readonly sells?: { readonly linkField: string } | undefined;
  readonly expires?: { readonly lastDayField: string } | undefined;
};

/** A node's own values, as a component's props are. */
type Values = Readonly<Record<string, unknown>>;

/** `values`' own `field`, never one an object has by its prototype. */
const own = (values: Values, field: string): unknown =>
  Object.hasOwn(values, field) ? values[field] : undefined;

/**
 * The kind named `type` in `kinds` (a catalogue, or a library's components), never a name every
 * object has (`constructor`): a type a site holds is a person's data.
 */
export function kindIn<K>(kinds: Readonly<Record<string, K>>, type: string): K | undefined {
  return Object.hasOwn(kinds, type) ? kinds[type] : undefined;
}

/**
 * The HTML, CSS and script a node of kind `kind` holds of its own, in the field it declares in
 * `ownCode` (a Custom Code element's), or none: Site Check reads it, and the export writes it as
 * it is.
 */
export function ownCodeOf(kind: Declared | undefined, values: Values): string | undefined {
  const field = kind?.ownCode?.field;
  const code = field === undefined ? undefined : own(values, field);
  return typeof code === "string" ? code : undefined;
}

/**
 * The trimmed payment link of a node whose kind sells something (`sells`, a Buy button's), ""
 * when it has none; none for a kind that sells nothing.
 */
export function soldLinkOf(kind: Declared | undefined, values: Values): string | undefined {
  const field = kind?.sells?.linkField;
  if (field === undefined) return undefined;
  const link = own(values, field);
  return typeof link === "string" ? link.trim() : "";
}

/**
 * The last day a node of an expiring kind (`expires`, an Announcement bar's) shows, as it's set;
 * none for another kind, or a value that isn't text.
 */
export function lastDayOf(kind: Declared | undefined, values: Values): string | undefined {
  const field = kind?.expires?.lastDayField;
  const day = field === undefined ? undefined : own(values, field);
  return typeof day === "string" ? day : undefined;
}
