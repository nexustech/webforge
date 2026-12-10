import type { DisabledReasonText } from "@webforge/i18n";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { tipWithReason } from "./disabled-reason.js";
import { useRovingEntry } from "./roving-entry.js";
import { Tooltip, TooltipContent, TooltipTrigger, useTooltipRoot } from "./tooltip.js";

/**
 * A segmented control: Desktop · Tablet · Mobile, Design | Content. Its own element leaves the tab
 * order once an option has had the focus, so Shift+Tab can leave one that comes first in a dialog
 * (a link's kind, {@link useRovingEntry}, #1650).
 */
export function ToggleGroup({
  className,
  onFocus,
  ...props
}: ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      className={cn(
        "inline-flex items-center rounded-md border border-control-edge bg-input",
        className,
      )}
      {...useRovingEntry(onFocus)}
      {...props}
    />
  );
}

/** Props of {@link ToggleGroupItem}. */
type ToggleGroupItemProps = Omit<
  ComponentProps<typeof ToggleGroupPrimitive.Item>,
  "title" | "asChild" | "disabled"
> & {
  /** Never: an option that's off says why, with {@link ToggleGroupItemProps.unavailable} (#2187). */
  readonly disabled?: never;
  /**
   * Why it's off, from `reason()`, or `false` while it's available (UR-11, #2187), as a `Button`'s
   * is: it looks off and can't be chosen, but keeps the keyboard's focus, and its tooltip says why.
   */
  readonly unavailable?: false | DisabledReasonText;
  /**
   * What the option is, shown on hover and on keyboard focus (#1011), in place of the browser's
   * `title`. It doesn't name the option: an icon-only one still needs its `aria-label`.
   */
  readonly tooltip?: ReactNode;
  /** The tooltip only while the option's text is cut short, to show the whole of it. */
  readonly tooltipWhenCut?: boolean;
};

/** One option of a {@link ToggleGroup}; the chosen one is filled with the accent colour. */
export function ToggleGroupItem({
  className,
  tooltip,
  tooltipWhenCut = false,
  unavailable,
  onClick,
  children,
  ...props
}: ToggleGroupItemProps) {
  const { trigger, root } = useTooltipRoot(tooltipWhenCut);
  // The reason it's off, if it is.
  const off = unavailable === false || unavailable === undefined ? undefined : unavailable;
  const shown = tipWithReason(tooltip, off);
  const item = {
    "data-slot": "toggle-group-item",
    className: cn(
      "inline-flex h-[26px] min-w-7 items-center justify-center gap-1.5 rounded-sm px-2 text-xs",
      "font-medium text-muted-foreground outline-none hover:text-foreground",
      "focus-visible:focus-ring disabled:pointer-events-none disabled:text-disabled",
      "aria-disabled:cursor-default aria-disabled:text-disabled aria-disabled:hover:text-disabled",
      "data-[state=on]:bg-accent data-[state=on]:text-accent-foreground",
      "[&_svg]:size-4 [&_svg]:shrink-0",
      className,
    ),
    ...props,
    ...(unavailable === undefined ? {} : { "aria-disabled": off !== undefined }),
    // Prevented, Radix doesn't choose it: a click, Space or Enter on an option that's off.
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (off !== undefined) {
        event.preventDefault();
        return;
      }
      onClick?.(event);
    },
  };
  // An option that can be off keeps its tooltip, closed while there's nothing to say, so going
  // off and on doesn't remount it.
  if (tooltip === undefined && unavailable === undefined)
    return <ToggleGroupPrimitive.Item {...item}>{children}</ToggleGroupPrimitive.Item>;
  return (
    <Tooltip {...(shown === undefined ? { open: false, onOpenChange: () => undefined } : root)}>
      {/* The item outside, the tooltip's trigger inside: each sets `data-state`, and the item's
          ("on") must win, as its look follows it. */}
      <ToggleGroupPrimitive.Item {...item} asChild>
        <TooltipTrigger
          ref={trigger}
          data-tooltip-text={typeof tooltip === "string" ? tooltip : undefined}
        >
          {children}
        </TooltipTrigger>
      </ToggleGroupPrimitive.Item>
      <TooltipContent>{shown}</TooltipContent>
    </Tooltip>
  );
}
