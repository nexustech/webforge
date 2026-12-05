import type { ReactNode } from "react";
import { SectionTitle } from "./typography.js";

/**
 * A column's title in the Footer: a section's title drawn in its column form, as a small title, an
 * `<h2>` as every heading in a Footer column is (#1922). An empty one is left out of the export.
 */
export function FooterColumnTitle({ children }: { readonly children: ReactNode }) {
  if (typeof children === "string" && children.trim() === "") return null;
  return (
    <SectionTitle size="small" heading="h2">
      {children}
    </SectionTitle>
  );
}
