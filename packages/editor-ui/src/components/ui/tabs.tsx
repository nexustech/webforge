import { Tabs as TabsPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { useRovingEntry } from "./roving-entry.js";

/** Panel tabs (Add · Layers · Edit…): a 32 px strip on the tabs colour. */
export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root data-slot="tabs" className={cn("flex flex-col", className)} {...props} />
  );
}

/**
 * The strip that holds the {@link TabsTrigger}s: the active one sits on the panel below. Its own
 * element leaves the tab order once a tab has had the focus, so Shift+Tab can leave tabs that come
 * first in a dialog ({@link useRovingEntry}, #1650).
 */
export function TabsList({
  className,
  onFocus,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn("flex h-8 shrink-0 items-stretch bg-tabs px-1 pt-1", className)}
      {...useRovingEntry(onFocus)}
      {...props}
    />
  );
}

/**
 * One tab (LF-5): bold, in sentence case. In a strip, the active tab is lifted out of it (#524): a
 * gradient from a lighter top into the panel's own background, its text at full strength, under a
 * 2 px accent edge. In a list down the side (`orientation="vertical"`, a dialog's sections), the
 * chosen row has the accent's fill instead, as a list's selected row does (#564).
 */
export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-t-sm px-2.5 text-xs font-semibold",
        "text-tab-inactive outline-none hover:text-foreground",
        "focus-visible:focus-ring-inset disabled:text-disabled",
        // A strip's active tab is lifted (#524); a list down the side (a dialog's sections, LF-12)
        // marks its chosen row with the accent, as a list does (#564).
        "data-[orientation=horizontal]:data-[state=active]:bg-linear-to-b data-[orientation=horizontal]:data-[state=active]:from-tab-active-top data-[orientation=horizontal]:data-[state=active]:to-panel",
        "data-[orientation=horizontal]:data-[state=active]:text-foreground data-[orientation=horizontal]:data-[state=active]:shadow-[inset_0_2px_0_var(--tab-active-edge)]",
        "data-[orientation=vertical]:data-[state=active]:bg-accent data-[orientation=vertical]:data-[state=active]:text-accent-foreground",
        "[&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}

/** The content shown for the active tab. */
export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      // Positioned, so a child placed absolutely (a visually hidden input) is placed in the tab, not
      // against something outside it: in a tab that scrolls, it would make the dialog scroll too
      // (#1437, #1443, #1535).
      className={cn(
        "relative min-h-0 flex-1 bg-panel outline-none focus-visible:focus-ring-inset",
        className,
      )}
      {...props}
    />
  );
}
