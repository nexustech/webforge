import type { ReactNode } from "react";

/** Something to know of the selected element, in a box under the Edit panel's heading. */
export function EditNotice({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mx-3 mt-2 flex flex-col items-start gap-2 rounded-md border border-border bg-tabs p-2 text-xs">
      {children}
    </div>
  );
}
