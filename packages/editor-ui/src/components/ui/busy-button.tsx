import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { Button } from "./button.js";
import { LoadingSpinner } from "./loading.js";

/**
 * A button whose own work is under way: once it has taken a while (`useShownAfterDelay`) it shows
 * a spinner drawn over its words, so it keeps its look and its width (UI rules 9.2, anti-pattern
 * 37). Busy isn't off: one that does nothing meanwhile says so with `unavailable`, or ignores the
 * press itself.
 */
export function BusyButton({
  busy,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "asChild" | "aria-busy"> & { readonly busy: boolean }) {
  return (
    <Button className={cn("relative", className)} aria-busy={busy} {...props}>
      <span className={busy ? "opacity-0" : undefined}>{children}</span>
      {busy ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <LoadingSpinner />
        </span>
      ) : null}
    </Button>
  );
}
