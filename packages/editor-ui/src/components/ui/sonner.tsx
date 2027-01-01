import { t } from "@webforge/i18n";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
} from "react";
import { Toaster as Sonner } from "sonner";
import { LoadingSpinner } from "./loading.js";

/**
 * A toast's `className` whose button is quiet, as a secondary button is: a long task's Cancel,
 * where a filled button would be the only thing that stands out (#1014).
 */
export const QUIET_ACTION_TOAST = "toast-quiet-action";

/**
 * A toast's options when it's the only word the person gets of something, which they may have looked
 * away from: it stays until they close it. Others go after 4 seconds.
 */
export const UNTIL_CLOSED = { duration: Number.POSITIVE_INFINITY, closeButton: true } as const;

/**
 * Whether `target` is in the toasts (#1528): a modal dialog lets the focus in (the focus scope's
 * patch), and a key or a click there is the toast's, never the dialog's behind it.
 */
export function inToasts(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-sonner-toaster]") !== null;
}

/**
 * Calls `listener` once the person isn't on the toasts, with the pointer or the focus (#1807): at
 * once if they aren't. Sonner spreads the toasts out while they are, and stops their time. Returns
 * what stops it waiting.
 */
export function whenOffToasts(listener: () => void): () => void {
  const areOn = () => document.querySelector("[data-sonner-toast][data-expanded=true]") !== null;
  if (!areOn()) {
    listener();
    return () => undefined;
  }
  const watch = new MutationObserver(() => {
    if (areOn()) return;
    watch.disconnect();
    listener();
  });
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ["data-expanded"],
  });
  return () => watch.disconnect();
}

/** Whether toasts that set no time of their own stay: in stories only ({@link ToastsStayInStories}). */
const ToastsStay = createContext(false);

/**
 * Stories only (#2553): inside it, a {@link Toaster} keeps a toast that sets no time of its own until
 * it's closed, so a story's screenshot shows it however late it's taken, where Sonner would close it
 * after 4 s. The Storybook preview wraps every story in it (`.storybook/preview.tsx`); the package
 * doesn't export it, so the app never has it. A time the toast sets itself, or one passed to the
 * Toaster, still wins: such a story passes `Infinity` itself (the undo notices', 6 s and 10 s).
 */
export function ToastsStayInStories({ children }: { readonly children: ReactNode }) {
  return <ToastsStay value={true}>{children}</ToastsStay>;
}

/**
 * Where toasts appear (Undo toasts, "Site exported"). Sonner styles the toasts from the theme
 * tokens. Show a toast with `toast()` from this package.
 *
 * `theme` is the window's appearance, which every caller passes: a default would draw a screen's
 * toasts in it whatever the person chose, as the start screen's were (#1970).
 */
export function Toaster({
  theme,
  ...props
}: Omit<ComponentProps<typeof Sonner>, "theme"> & { readonly theme: "dark" | "light" }) {
  const host = useRef<HTMLDivElement>(null);
  useFocusBackFromNotices(host);
  const stay = useContext(ToastsStay);
  return (
    <div ref={host} className="contents">
      <Sonner
        theme={theme}
        position="bottom-center"
        className="toaster group"
        // Every progress notice draws the editor's one spinner (#1745), not Sonner's own.
        icons={{ loading: <LoadingSpinner /> }}
        toastOptions={{
          // A toast that waits to be closed has a close button (#1512): named in the app's words.
          closeButtonAriaLabel: t("ui.close"),
          classNames: {
            // Clickable with a modal dialog open too, which turns the page's pointer events off (#1528):
            // the ones shown only, as Sonner keeps those past the stack hidden and unclickable.
            toast:
              "data-[visible=true]:pointer-events-auto! rounded-md! border-border-strong! bg-popover! text-popover-foreground! text-sm!",
            description: "text-muted-foreground!",
            // In a toast marked QUIET_ACTION_TOAST, the secondary colours: by a more specific rule,
            // not by which comes later in the stylesheet.
            actionButton:
              "bg-primary! text-primary-foreground! [.toast-quiet-action_&]:bg-secondary! [.toast-quiet-action_&]:text-secondary-foreground!",
            cancelButton: "bg-secondary! text-secondary-foreground!",
          },
        }}
        {...(stay ? { duration: Number.POSITIVE_INFINITY } : {})}
        {...props}
      />
    </div>
  );
}

/**
 * Gives the focus back to what had it before it came into the notices (#1528), when the notice
 * holding it goes while others stay: Chromium fires no focusout for a removed element, so the focus
 * falls to <body>, behind a dialog if one is open, where the next Escape would close it. Sonner
 * gives it back itself only when the last notice goes. Watches the notices in `host` alone.
 */
function useFocusBackFromNotices(host: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    let returnTo: HTMLElement | null = null;
    let inside = false;
    const onFocusIn = (event: FocusEvent) => {
      const now = inToasts(event.target);
      const from = event.relatedTarget;
      if (now && !inside && from instanceof HTMLElement && !inToasts(from)) returnTo = from;
      inside = now;
    };
    const observer = new MutationObserver(() => {
      if (!inside || document.activeElement !== document.body) return;
      inside = false;
      if (returnTo?.isConnected === true) returnTo.focus();
      returnTo = null;
    });
    document.addEventListener("focusin", onFocusIn);
    observer.observe(element, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      observer.disconnect();
    };
  }, [host]);
}

export { toast } from "sonner";
