import { Tooltip as TooltipPrimitive } from "radix-ui";
import {
  type ComponentProps,
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/cn.js";
import { movedByKey } from "../../lib/moved-by-key.js";
import { textShortfall } from "../../lib/text-shortfall.js";
import { describedBy } from "./field-control.js";

/** Whether a {@link TooltipProvider} is above: the app's, a story's or a test's. */
const Provided = createContext(false);

/** Shares tooltip timing across the app; wrap the app once. */
export function TooltipProvider({
  delayDuration = 400,
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration} {...props}>
      <Provided value>{children}</Provided>
    </TooltipPrimitive.Provider>
  );
}

/**
 * A tooltip: a {@link TooltipTrigger} and its {@link TooltipContent}. It shares the app's
 * {@link TooltipProvider}, so moving along a toolbar shows each tooltip at once after the first; a
 * panel rendered on its own (a test's) gets one of its own (#1011).
 */
export function Tooltip(props: ComponentProps<typeof TooltipPrimitive.Root>) {
  const root = <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
  return useContext(Provided) ? root : <TooltipProvider>{root}</TooltipProvider>;
}

/**
 * Whether the person's own key has just moved the focus to `element`, not a click, nor the app
 * giving it back as a dialog or menu closes: closed with Escape, the browser shows that focus as
 * the keyboard's too (`:focus-visible`), so it alone doesn't say (#2836).
 */
function focusedByKey(element: Element): boolean {
  if (!movedByKey()) return false;
  try {
    return element.matches(":focus-visible");
  } catch {
    // A DOM without the selector (a test's): as a keyboard's.
    return true;
  }
}

/**
 * The element the tooltip describes; use `asChild` around a button. Focus opens the tooltip only
 * when the person's own key moved it there (5.5, #2836): a closed dialog or menu gives its button
 * the focus back, and a tooltip shown then would sit over whatever is clicked next and take the
 * click.
 *
 * `data-tooltip-trigger` marks it for the checks in `e2e`: with `asChild` the control's own
 * `data-slot` (a `Button`'s) takes the place of this one.
 */
export function TooltipTrigger({
  onFocus,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      {...props}
      data-tooltip-trigger=""
      onFocus={(event) => {
        onFocus?.(event);
        // Radix opens the tooltip on focus unless the event's default is prevented. The element
        // focused, not the trigger: a `disableable` control's wrapper hears its control's focus.
        if (event.target instanceof Element && !focusedByKey(event.target)) {
          event.preventDefault();
        }
      }}
    />
  );
}

/** Whether `element`'s text, or text in it cut short with an ellipsis (`truncate`), doesn't fit. */
function cut(element: Element | null): boolean {
  return element !== null && textShortfall(element) > 0;
}

/** What can take the focus: a control round text that can't, whose tooltip shows it whole. */
const FOCUSABLE = "button, a[href], input, select, textarea, summary, [tabindex]";

/**
 * A tooltip's root, whether it's open, and the ref for its trigger. With `whenCut` it opens only
 * while the trigger's text is cut short: a label whose tooltip shows the whole of it.
 *
 * Cut text the focus can't reach (a site's name in its card) opens its tooltip on the keyboard's
 * focus of the control round it, and closes as that loses it (#1731, UI rules §8.4).
 */
export function useTooltipRoot(whenCut: boolean) {
  // The element under the trigger, whatever it is: Radix types it as a button.
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!whenCut) return;
    // The focusable control round the trigger, found as the focus moves rather than once, so a
    // trigger or a control swapped since keeps its tooltip.
    const holderOf = (target: EventTarget | null): HTMLElement | undefined => {
      const element = trigger.current;
      if (element === null || element.matches(FOCUSABLE)) return undefined;
      const holder = element.parentElement?.closest<HTMLElement>(FOCUSABLE) ?? undefined;
      return holder !== undefined && holder === target ? holder : undefined;
    };
    const onFocus = (event: FocusEvent) => {
      const holder = holderOf(event.target);
      if (holder !== undefined && focusedByKey(holder) && cut(trigger.current)) setOpen(true);
    };
    const onBlur = (event: FocusEvent) => {
      if (holderOf(event.target) !== undefined) setOpen(false);
    };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
    };
  }, [whenCut]);
  const root: ComponentProps<typeof Tooltip> = {
    open,
    onOpenChange: (next) => setOpen(next && (!whenCut || cut(trigger.current))),
  };
  return { trigger, root, open };
}

/**
 * `children`, one element, with a tooltip: on pointing at it, and on the keyboard's focus when it
 * takes focus. In place of the browser's `title`, which is slow, unstyled and never shown on focus
 * (#1011); it names nothing, so an icon still needs its `aria-label`.
 *
 * One that's off but keeps the focus and the pointer (`aria-disabled`: a `Button`'s `unavailable`, a
 * menu item's `reasonAs="tooltip"`) is its tooltip's trigger as any other is, with no wrapper
 * (#2266). It's described by the tooltip's text before it opens too, from a hidden copy.
 *
 * - `disableable`: the element is a control that can be natively `disabled`, with
 *   `disabled:pointer-events-none`: then it gets no pointer events (without that, Chromium sends
 *   them, #2049), so the tooltip hangs on a wrapper, enabled or not: a wrapper that came and went
 *   would remount the control, closing a menu it had open. Radix describes the wrapper by the
 *   tooltip, so the control gets the description itself while it's open, as a control under the
 *   trigger would, and for as long as it's disabled, when the keyboard can't reach it to open the
 *   tooltip.
 * - `whenCut`: only while its text is cut short, to show the whole of it.
 * - `side`: where it opens, above unless said (`"right"` beside a menu's row, so it covers none of
 *   the rows the pointer moves to next, #2708), and `sideOffset`, how far from the element.
 * - `tooltip` undefined, null, false or "": none for now, so one that comes and goes (an unavailable
 *   button's reason, #1451) doesn't remount its control.
 *
 * Not for an element that sets `data-state` itself (a toggle or a tab): the tooltip's would
 * replace it. `ToggleGroupItem` takes a `tooltip` of its own.
 */
export function WithTooltip({
  tooltip,
  disableable = false,
  whenCut = false,
  side,
  sideOffset,
  children,
}: {
  readonly tooltip: ReactNode | undefined;
  readonly disableable?: boolean;
  readonly whenCut?: boolean;
  readonly side?: ComponentProps<typeof TooltipContent>["side"];
  readonly sideOffset?: number | undefined;
  readonly children: ReactElement<{
    readonly "aria-describedby"?: string | undefined;
    readonly disabled?: boolean | undefined;
    readonly "aria-disabled"?: boolean | "true" | "false" | undefined;
    readonly "aria-hidden"?: boolean | "true" | "false" | undefined;
  }>;
}) {
  const tooltipRoot = useTooltipRoot(whenCut);
  const { trigger } = tooltipRoot;
  const none =
    tooltip === undefined || tooltip === null || typeof tooltip === "boolean" || tooltip === "";
  // None for now: never opened, and describing nothing.
  const root: ComponentProps<typeof Tooltip> = none
    ? { open: false, onOpenChange: () => undefined }
    : tooltipRoot.root;
  const open = !none && tooltipRoot.open;
  const description = useId();
  // Left out where not given (`exactOptionalPropertyTypes` lets no `undefined` through), so
  // `TooltipContent`'s own defaults apply: above, 4 px away.
  const placement = {
    ...(side === undefined ? {} : { side }),
    ...(sideOffset === undefined ? {} : { sideOffset }),
  };
  // What it says, on the trigger, for the check that cut text has a tooltip saying it whole
  // (e2e/visual/cut-text-faults.ts, #1731).
  const text = typeof tooltip === "string" && tooltip !== "" ? tooltip : undefined;
  // One hidden from screen readers (a mouse's shortcut) has no one to describe it to.
  const hidden = children.props["aria-hidden"];
  const read = hidden !== true && hidden !== "true";
  const own = children.props["aria-describedby"];
  if (!disableable) {
    const off = children.props["aria-disabled"];
    const described = read && !none && (off === true || off === "true");
    return (
      <Tooltip {...root}>
        {/* Before the control, not after: `space-y-*` gives every child but the last a margin, which
            a last child, hidden or not, would hand the control. */}
        {described && (
          <span id={description} hidden>
            {tooltip}
          </span>
        )}
        <TooltipTrigger asChild ref={trigger} data-tooltip-text={text}>
          {/* Named only while the tooltip is closed: open, Radix adds the tooltip's own id to the
              control's, and the text would be read twice. */}
          {described
            ? cloneElement(children, {
                "aria-describedby": describedBy(own, open ? undefined : description),
              })
            : children}
        </TooltipTrigger>
        <TooltipContent {...placement}>{tooltip}</TooltipContent>
      </Tooltip>
    );
  }
  // A disabled button can't take the keyboard's focus, so its tooltip (why it's off) is its
  // description for as long as it's disabled, not only while the pointer opens it.
  const described = read && !none && (open || children.props.disabled === true);
  return (
    <Tooltip {...root}>
      <TooltipTrigger asChild ref={trigger} data-tooltip-text={text}>
        <span className="inline-flex">
          {cloneElement(children, {
            "aria-describedby": describedBy(own, described ? description : undefined),
          })}
          {read && (
            // A description is read from a hidden element too, and this one isn't read twice. It
            // stays in the page while the tooltip comes and goes, only `aria-describedby` following
            // it: removed as the tooltip closed on blur, mid-Tab, it threw a dialog's focus back
            // to the dialog (#1672). The focus trap's patch covers that too; this keeps it from
            // resting on the patch alone.
            <span id={description} hidden>
              {tooltip}
            </span>
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent {...placement}>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/** The tooltip's text, wrapped at 288 px, as wide as the Not saved popover (#2836). */
export function TooltipContent({
  className,
  sideOffset = 4,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          // A line break in its text starts a new line: a card's name, then where it is (#1731).
          // Broken anywhere, a file's path has no spaces to wrap at.
          "z-50 max-w-72 rounded-sm border border-border-strong bg-popover px-2 py-1 text-xs wrap-anywhere whitespace-pre-line",
          "text-popover-foreground shadow-md animate-in fade-in-0",
          "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}
