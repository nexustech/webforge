/** `value` as text, if it is some: what a plain text field holds in the export. */
export const plainText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;
