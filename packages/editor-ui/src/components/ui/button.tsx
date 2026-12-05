import type { DisabledReasonText } from "@webforge/i18n";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { DisabledReason } from "./disabled-reason.js";
import { WithTooltip } from "./tooltip.js";

/**
 * Button styles (UI1: small corners; a standard button 24.5 px high at the editor's 14 px rem,
 * #1015). Disabled, a button of any variant has muted text and icons, a colour-coded icon too; one
 * with a fill has a muted fill as well, not its own colour behind grey text (#1010).
 */
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium outline-none transition-colors focus-visible:focus-ring disabled:pointer-events-none disabled:text-disabled [&:disabled_svg]:text-disabled aria-disabled:cursor-default aria-disabled:text-disabled [&[aria-disabled=true]_svg]:text-disabled aria-invalid:ring-2 aria-invalid:ring-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary-hover disabled:bg-muted aria-disabled:bg-muted aria-disabled:hover:bg-muted",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:bg-muted aria-disabled:bg-muted aria-disabled:hover:bg-muted",
        outline:
          "border border-border bg-transparent hover:bg-hover aria-disabled:hover:bg-transparent",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 disabled:bg-muted aria-disabled:bg-muted aria-disabled:hover:bg-muted",
        ghost: "hover:bg-hover aria-disabled:hover:bg-transparent",
        link: "text-info underline-offset-4 hover:underline",
      },
      size: {
        default: "h-7 px-2.5",
        sm: "h-7 px-2 text-xs",
        icon: "size-7",
        "icon-sm": "size-7",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/**
 * A {@link Button}'s tooltip: what it does, or, with `unavailable` given, why it's off. A reason
 * comes from `reason(key)` only (UR-11, #1796), so with `unavailable` the tooltip is a
 * `DisabledReasonText`, never any other text.
 */
type ButtonTooltip =
  | {
      /**
       * What the button does, shown on hover and on keyboard focus, disabled or not (#1011). The
       * browser's `title` is slow, unstyled and never shown on focus, so a button has none. It
       * doesn't name the button: an icon-only one still needs its `aria-label`. Keep it (and
       * `disabled`) given or not for good: adding or dropping either one remounts the button.
       */
      readonly tooltip?: ReactNode;
      readonly unavailable?: undefined;
      readonly availableTooltip?: undefined;
    }
  | {
      /**
       * Why it's off, while it's `unavailable`, from `reason(key)` (UR-11, #1796); undefined
       * while it's available, as an available button needs no tooltip that repeats its name. It
       * may come and go: the button keeps its tooltip's wrapper, and shows none while this is
       * undefined (#1451).
       */
      readonly tooltip?: DisabledReasonText | undefined;
      /**
       * Unavailable but still reachable (#1517, #1451): looks disabled and ignores clicks, but
       * keeps the keyboard's focus, so its `tooltip`, which says why, reaches the keyboard and a
       * screen reader as well as the pointer. Use it, rather than `disabled`, where the reason
       * matters. It holds a menu's trigger closed too (`asChild` under a `DropdownMenuTrigger`):
       * Radix opens one on pointer down and on Enter, Space or the down arrow, unless that
       * event's default is prevented. Like `disabled`, keep it given or not for good.
       */
      readonly unavailable: boolean;
      /**
       * What it does, shown while it's available, where that says more than its name: Reset's
       * "Every Button takes the theme's colours… again". A reason never goes here.
       */
      readonly availableTooltip?: ReactNode;
    };

/**
 * The props of a {@link Button}'s tooltip, for a wrapper that never takes one (a dialog's Cancel):
 * left out with `Omit`, which would otherwise merge the two kinds of tooltip into one.
 */
export type ButtonTooltipKey = keyof ButtonTooltip;

/** Props of {@link Button}. `asChild` renders the child element with the button's styles. */
export type ButtonProps = Omit<ComponentProps<"button">, "title"> &
  VariantProps<typeof buttonVariants> & {
    readonly asChild?: boolean;
  } & ButtonTooltip;

/** The keys that press a button or open a menu from its trigger. */
const OPENING_KEYS = new Set(["Enter", " ", "ArrowDown"]);

/** A button. Defaults to `type="button"` so it never submits a form by accident. */
export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  tooltip,
  unavailable,
  availableTooltip,
  onClick,
  onPointerDown,
  onKeyDown,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  const button = (
    <Comp
      data-slot="button"
      // Its kind, for the footer rule's check (#1444): `default` when none is given.
      data-variant={variant ?? "default"}
      className={cn(buttonVariants({ variant, size, className }))}
      {...(asChild ? {} : { type })}
      {...props}
      {...(unavailable === undefined ? {} : { "aria-disabled": unavailable })}
      onClick={(event) => {
        if (unavailable === true) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      // Prevented first, so a menu's trigger (its handlers come in through these props) sees the
      // default prevented and stays closed.
      onPointerDown={(event) => {
        if (unavailable === true) event.preventDefault();
        onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        if (unavailable === true && OPENING_KEYS.has(event.key)) event.preventDefault();
        onKeyDown?.(event);
      }}
    />
  );
  if (tooltip === undefined && unavailable === undefined) return button;
  // While it's unavailable its tooltip is why (UR-11), in the shared piece as every reason is;
  // while it's available, only `availableTooltip`, never a reason.
  let shown: ReactNode = tooltip;
  if (unavailable === false) shown = availableTooltip;
  else if (unavailable === true && tooltip !== undefined) {
    shown = <DisabledReason>{tooltip}</DisabledReason>;
  }
  return (
    <WithTooltip
      tooltip={shown}
      disableable={props.disabled !== undefined || unavailable !== undefined}
    >
      {button}
    </WithTooltip>
  );
}
