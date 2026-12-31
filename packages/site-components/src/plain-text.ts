import type { ReactNode } from "react";

/** `value` as text, if it is some: what a plain text field holds in the export. */
export const plainText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/**
 * Whether a text edited on the canvas has nothing to draw: it's empty or blank in the export. On the
 * canvas it never is, as its editor is there to type in.
 */
export const isEmptyText = (text: ReactNode): boolean =>
  typeof text === "string" && text.trim() === "";
