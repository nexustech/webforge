import type { ReactNode } from "react";
import { isEmptyText } from "./plain-text.js";
import { SectionTitle } from "./typography.js";

/**
 * A column's title in the Footer: a section's title drawn in its column form, as a small title, an
 * `<h2>`, one level under the page's `<h1>`, as a Heading in a Footer column is (#1922). An empty
 * one is left out of the export.
 */
export function FooterColumnTitle({ children }: { readonly children: ReactNode }) {
  if (isEmptyText(children)) return null;
  return (
    <SectionTitle size="small" level="h2">
      {children}
    </SectionTitle>
  );
}
