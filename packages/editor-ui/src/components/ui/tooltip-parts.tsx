import { Slot, Tooltip as TooltipPrimitive } from "radix-ui";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useState,
} from "react";
import { cn } from "../../lib/cn.js";
import { movedByKey } from "../../lib/moved-by-key.js";
import { describedBy } from "./field-control.js";
import { useMenuCollision } from "./menu-clearance.js";

// The tooltip's parts, on Radix's Tooltip. The editor has over a hundred tooltips and one open at
// a time, so a closed one mounts nothing of Radix's (#2505): its trigger is a plain element with a
// few handlers, always at the same place in the tree, so it keeps its focus. The first event that
// may open it mounts Radix's tree where the content is, whose own trigger draws nothing and stands
// for the element; it goes once the tooltip has closed.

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

/** The trigger's events Radix answers, and so what it's told of them. */
type EventName =
  | "onPointerMove"
  | "onPointerLeave"
  | "onPointerDown"
  | "onFocus"
  | "onBlur"
  | "onClick";
type Heard = { readonly name: EventName; readonly event: SyntheticEvent };

/** What Radix gives its trigger: its answers to those events, and what the element says of it. */
type RadixTrigger = { readonly [name in EventName]?: (event: never) => void } & {
  readonly "aria-describedby"?: string | undefined;
  readonly "data-state"?: string | undefined;
};

/** What Radix says of the trigger: what describes it while the tooltip is open, and its state. */
type Said = { readonly describedBy: string | undefined; readonly state: string | undefined };
const CLOSED: Said = { describedBy: undefined, state: "closed" };

/**
 * Hears the trigger's events for Radix, mounting its tree at the first that may open the tooltip,
 * and unmounting it once it has closed and faded out.
 */
class Relay {
  /** The trigger's element. */
  #element: HTMLElement | null = null;
  /** Radix's trigger, while its tree is mounted. */
  #radix: RadixTrigger | null = null;
  /** What came before Radix's tree was mounted, for it to hear then. */
  #waiting: Heard[] = [];
  /** Where the pointer is; `spent`: still there since the tooltip closed, which stays closed. */
  #pointer: "off" | "on" | "spent" = "off";
  /** Whether the tooltip is drawn, fading out included. */
  #drawn = false;
  #open = false;
  readonly #setLive: (live: boolean) => void;

  constructor(setLive: (live: boolean) => void) {
    this.#setLive = setLive;
  }

  get element(): HTMLElement | null {
    return this.#element;
  }

  /** Takes the trigger's element, as React draws it or takes it away. */
  on(element: HTMLElement | null): void {
    this.#element = element;
  }

  hear(name: EventName, event: SyntheticEvent): void {
    if (name === "onPointerMove") {
      if (this.#pointer === "spent") return;
      this.#pointer = "on";
    } else if (name === "onPointerLeave") {
      this.#pointer = "off";
    } else if (name === "onBlur" || name === "onClick") {
      // Radix drops a tooltip it was about to open, too, until the pointer comes back.
      this.#spend();
    }
    const opens = name === "onPointerMove" || name === "onFocus";
    if (this.#radix !== null && this.#waiting.length === 0) {
      this.#answer({ name, event });
    } else if (opens) {
      this.#waiting.push({ name, event });
      this.#setLive(true);
    } else if (this.#waiting.length > 0) {
      // Radix is to hear only what may still open the tooltip. Told of the focus and its loss at
      // once, it would open the tooltip and miss the second.
      this.#drop(name);
    }
  }

  /** Forgets what waits and `name` ends: the pointer's moves as it leaves, else everything. */
  #drop(name: EventName): void {
    this.#waiting =
      name === "onPointerLeave" ? this.#waiting.filter((heard) => heard.name === "onFocus") : [];
    if (this.#waiting.length === 0) this.#setLive(false);
  }

  #answer({ name, event }: Heard): void {
    this.#radix?.[name]?.(event as never);
    if (name === "onPointerLeave" || name === "onBlur" || name === "onClick") this.#settle();
  }

  #spend(): void {
    if (this.#pointer === "on") this.#pointer = "spent";
  }

  /** Unmounts Radix's tree if it has nothing left to do. */
  #settle(): void {
    if (!this.#open && !this.#drawn && this.#pointer !== "on") this.#setLive(false);
  }

  /** Radix's trigger as last drawn; null as its tree goes. */
  heardBy(trigger: RadixTrigger | null): void {
    this.#radix = trigger;
  }

  /** Radix's tree is mounted: it hears what came before. */
  catchUp(): void {
    for (const heard of this.#waiting.splice(0)) this.#answer(heard);
  }

  nowOpen(open: boolean): void {
    if (this.#open && !open) this.#spend();
    this.#open = open;
  }

  nowDrawn(drawn: boolean): void {
    this.#drawn = drawn;
    if (!drawn) this.#settle();
  }
}

/** What a tooltip's parts share. */
type Parts = {
  readonly relay: Relay;
  /** Whether Radix's tree is mounted. */
  readonly live: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly said: Said;
  readonly setSaid: (said: Said) => void;
};
const TooltipParts = createContext<Parts | null>(null);

function useParts(): Parts {
  const parts = use(TooltipParts);
  if (parts === null) throw new Error("a tooltip's part is outside its Tooltip");
  return parts;
}

/**
 * A tooltip: a {@link TooltipTrigger} and its {@link TooltipContent}, after it. It shares the app's
 * {@link TooltipProvider}, so moving along a toolbar shows each tooltip at once after the first; a
 * panel rendered on its own (a test's) gets one of its own (#1011).
 */
export function Tooltip({
  open: openProp,
  onOpenChange,
  children,
}: {
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  readonly children?: ReactNode;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const [live, setLive] = useState(open);
  // Opened with no event on the trigger: cut text, by the focus of the control round it.
  if (open && !live) setLive(true);
  const [said, setSaid] = useState(CLOSED);
  const [relay] = useState(() => new Relay(setLive));
  useLayoutEffect(() => {
    relay.nowOpen(open);
  }, [relay, open]);
  return (
    <TooltipParts
      value={{
        relay,
        live,
        open,
        onOpenChange: (next) => {
          setOwnOpen(next);
          onOpenChange?.(next);
        },
        said,
        setSaid,
      }}
    >
      {children}
    </TooltipParts>
  );
}

/**
 * The element the tooltip describes; use `asChild` around a button. Focus opens the tooltip only
 * when the person's own key moved it there (5.5, #2836): a closed dialog or menu gives its button
 * the focus back, and a tooltip shown then would sit over whatever is clicked next and take the
 * click. `:focus-visible` can't say: after Escape it's true for that focus, and after F6 pressed in
 * the canvas it's false in the editor's page.
 *
 * `data-tooltip-trigger` marks it for the checks in `e2e`: with `asChild` the control's own
 * `data-slot` (a `Button`'s) takes the place of this one.
 */
export function TooltipTrigger({
  asChild = false,
  ref,
  onPointerMove,
  onPointerLeave,
  onPointerDown,
  onFocus,
  onBlur,
  onClick,
  "aria-describedby": own,
  ...props
}: ComponentProps<"button"> & { readonly asChild?: boolean }) {
  const { relay, said } = useParts();
  const setElement = useCallback(
    (node: HTMLButtonElement | null) => {
      relay.on(node);
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
      return undefined;
    },
    [relay, ref],
  );
  /** The control's own handler first, then the tooltip's, unless that prevented the default. */
  const heard =
    <E extends SyntheticEvent>(name: EventName, handler: ((event: E) => void) | undefined) =>
    (event: E) => {
      handler?.(event);
      if (event.defaultPrevented) return;
      if (name === "onFocus" && !movedByKey(event.target)) return;
      relay.hear(name, event);
    };
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="tooltip-trigger"
      aria-describedby={describedBy(own, said.describedBy)}
      data-state={said.state}
      {...props}
      data-tooltip-trigger=""
      ref={setElement}
      onPointerMove={heard("onPointerMove", onPointerMove)}
      onPointerLeave={heard("onPointerLeave", onPointerLeave)}
      onPointerDown={heard("onPointerDown", onPointerDown)}
      onFocus={heard("onFocus", onFocus)}
      onBlur={heard("onBlur", onBlur)}
      onClick={heard("onClick", onClick)}
    />
  );
}

/**
 * Radix's trigger, which draws nothing: it stands for the element {@link TooltipTrigger} drew,
 * which the tooltip is placed against, and hands Radix's answers and words back to it.
 */
function Stand({ ref, ...radix }: RadixTrigger & { readonly ref?: Ref<HTMLElement> }) {
  const { relay, setSaid } = useParts();
  useImperativeHandle(ref, () => relay.element as HTMLElement, [relay]);
  useLayoutEffect(() => {
    relay.heardBy(radix);
  });
  const { "aria-describedby": describes, "data-state": state } = radix;
  useLayoutEffect(() => {
    // The same as closed, as it mounts: nothing to draw again.
    setSaid(
      describes === undefined && state === CLOSED.state
        ? CLOSED
        : { describedBy: describes, state },
    );
  }, [setSaid, describes, state]);
  useEffect(() => {
    // Once mounted for good: React's strict mode mounts it twice, and Radix drops its timer then.
    let here = true;
    queueMicrotask(() => {
      if (here) relay.catchUp();
    });
    return () => {
      here = false;
    };
  }, [relay]);
  useLayoutEffect(
    () => () => {
      relay.heardBy(null);
      setSaid(CLOSED);
    },
    [relay, setSaid],
  );
  return null;
}

/** Tells the relay the tooltip is drawn, until Radix takes it out, faded out. */
function Drawn() {
  const { relay } = useParts();
  useLayoutEffect(() => {
    relay.nowDrawn(true);
    return () => {
      relay.nowDrawn(false);
    };
  }, [relay]);
  return null;
}

/**
 * The tooltip's text, wrapped at 252 px (18rem), as the Not saved popover's is (#2836). It keeps
 * below the title bar's first row as menus do ({@link useMenuCollision}), opening under its control
 * where there's no room above: the window's own buttons are drawn over that row (#3025).
 */
export function TooltipContent({
  className,
  sideOffset = 4,
  collisionPadding,
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  const { live, open, onOpenChange } = useParts();
  const provided = use(Provided);
  const collision = useMenuCollision(collisionPadding);
  if (!live) return null;
  const root = (
    <TooltipPrimitive.Root data-slot="tooltip" open={open} onOpenChange={onOpenChange}>
      <TooltipPrimitive.Trigger asChild>
        <Stand />
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          data-slot="tooltip-content"
          sideOffset={sideOffset}
          collisionPadding={collision}
          className={cn(
            // A line break in its text starts a new line: a card's name, then where it is (#1731).
            // Broken anywhere, a file's path has no spaces to wrap at.
            "z-50 max-w-72 rounded-sm border border-border-strong bg-popover px-2 py-1 text-xs wrap-anywhere whitespace-pre-line",
            "text-popover-foreground shadow-md animate-in fade-in-0",
            "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
            className,
          )}
          {...props}
        >
          {children}
          <Drawn />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
  return provided ? root : <TooltipProvider>{root}</TooltipProvider>;
}
