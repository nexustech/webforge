/** Nothing in a field: empty text, an empty list, or no value at all, which a field shows alike. */
export const isEmptyValue = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);
