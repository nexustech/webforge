import type { DisabledReasonText } from "@webforge/i18n";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { tipWithReason } from "./disabled-reason.js";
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
        /**
         * Text that looks like a link (#2695). It owns its height and padding: none of the size's
         * padding, and its label's height, but never under 24.5 px, the target every control
         * meets (LF-18). The size gives it only its text size. Inside a sentence, add
         * `align-baseline` and a negative vertical margin of at least half of 24.5 px less the
         * line's height, rounded up so the line never grows: `-my-1` in the editor's 18 px
         * `text-xs` and `text-sm` lines (`theme.css`). The target then takes the line's own room.
         */
        link: "text-info underline-offset-4 hover:underline aria-disabled:hover:no-underline",
      },
      size: {
        default: "h-7 px-2.5",
        sm: "h-7 px-2 text-xs",
        icon: "size-7",
        "icon-sm": "size-7",
      },
      /**
       * A label that wraps rather than run past its button (#2678): for one that can be long (a
       * person's or an AI's words, an app's name) where its column is too narrow to hold it. The
       * size's height becomes its minimum, and a long word breaks too. Alignment and width stay
       * with the caller (`text-left`, `w-full`, `max-w-1/2`).
       */
      wrap: { true: "h-auto whitespace-normal [overflow-wrap:anywhere]" },
    },
    // Each size's height as a wrapping button's minimum, with room above and below its lines. An
    // icon-only button holds no label to wrap, but keeps its square as a minimum too.
    compoundVariants: [
      { wrap: true, size: ["default", "sm"], className: "min-h-7 py-1" },
      { wrap: true, size: ["icon", "icon-sm"], className: "size-auto min-h-7 min-w-7" },
      // A link's height and padding, last so they win over its size's and over `wrap`'s room
      // above and below (#2695): a wrapped link's lines sit as a sentence's do.
      { variant: "link", className: "h-auto min-h-7 p-0" },
    ],
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** Props of {@link Button}. `asChild` renders the child element with the button's styles. */
export type ButtonProps = Omit<ComponentProps<"button">, "title" | "disabled"> &
  VariantProps<typeof buttonVariants> & {
    readonly asChild?: boolean;
    /**
     * Never: a button that's off says why, with {@link ButtonProps.unavailable} (#2187, UR-11). A
     * bare `disabled` would turn it off with no reason, and out of the keyboard's reach too.
     */
    readonly disabled?: never;
    /**
     * What the button does, shown on hover and on keyboard focus, available or not (#1011). The
     * browser's `title` is slow, unstyled and never shown on focus, so a button has none. It
     * doesn't name the button: an icon-only one still needs its `aria-label`. Keep it (and
     * `unavailable`) given or not for good: adding or dropping either one remounts the button.
     */
    readonly tooltip?: ReactNode;
    /**
     * Why it's off, from `reason(key)` (UR-11, #1796), or `false` while it's available (#2023).
     * There's no `true`: a control that's off always says why, so one with no reason doesn't
     * compile. Unavailable, it looks disabled and ignores clicks but keeps the keyboard's focus,
     * so the reason reaches the keyboard and a screen reader as well as the pointer (#1517,
     * #1451); its tooltip shows what it does, then why it's off. Use it, rather than `disabled`,
     * where the reason matters. It holds a menu's trigger closed too (`asChild` under a
     * `DropdownMenuTrigger`): Radix opens one on pointer down and on Enter, Space or the down
     * arrow, unless that event's default is prevented. Keep it given or not for good: a reason
     * coming and going keeps the button's tooltip wrapper.
     */
    readonly unavailable?: false | DisabledReasonText;
    /**
     * Where the button sits in its parent's layout (`self-start`, `ml-auto`, `w-full`): on its
     * tooltip's wrapper while it has one (given `unavailable`), which takes its place in the
     * layout, else on the button (#2187). Classes in `className` style the button inside it.
     */
    readonly place?: string;
  };

/** The keys that press a button or open a menu from its trigger. */
const OPENING_KEYS = new Set(["Enter", " ", "ArrowDown"]);

/** A button. Defaults to `type="button"` so it never submits a form by accident. */
export function Button({
  className,
  variant,
  size,
  wrap,
  asChild = false,
  type = "button",
  tooltip,
  unavailable,
  place,
  onClick,
  onPointerDown,
  onKeyDown,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  // The reason it's off, if it is.
  const off = unavailable === false || unavailable === undefined ? undefined : unavailable;
  const button = (
    <Comp
      data-slot="button"
      // Its kind, for the footer rule's check (#1444): `default` when none is given.
      data-variant={variant ?? "default"}
      className={cn(
        buttonVariants({
          variant,
          size,
          wrap,
          className: unavailable === undefined ? cn(place, className) : className,
        }),
      )}
      {...(asChild ? {} : { type })}
      {...props}
      {...(unavailable === undefined ? {} : { "aria-disabled": off !== undefined })}
      onClick={(event) => {
        if (off !== undefined) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      // Prevented first, so a menu's trigger (its handlers come in through these props) sees the
      // default prevented and stays closed.
      onPointerDown={(event) => {
        if (off !== undefined) event.preventDefault();
        onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        if (off !== undefined && OPENING_KEYS.has(event.key)) event.preventDefault();
        onKeyDown?.(event);
      }}
    />
  );
  if (tooltip === undefined && unavailable === undefined) return button;
  return (
    <WithTooltip
      // What it does, then why it's off (UR-11), as every control's tooltip says it.
      tooltip={tipWithReason(tooltip, off)}
      disableable={unavailable !== undefined}
      {...(unavailable === undefined ? {} : { className: place })}
    >
      {button}
    </WithTooltip>
  );
}
