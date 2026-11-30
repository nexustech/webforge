import { LoaderCircle } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "../../lib/cn.js";

/**
 * How long work runs before anything says it's going (UI rules §8.1): work shorter than this shows
 * nothing, so nothing flashes. One figure for every busy state (#1745): the canvas's cover, the
 * start screen, the progress notices.
 */
export const LOADING_DELAY_MS = 1_000;

/**
 * Whether work that is `active` has been going for {@link LOADING_DELAY_MS}: `false` until then,
 * and in the same render as it ends, so a busy state shows only for work that takes a while.
 */
export function useShownAfterDelay(active: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return undefined;
    }
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [active]);
  // Not a render late: `shown` is reset only once the effect has run.
  return active && shown;
}

/**
 * The spinner every busy state draws (#1745), and the progress notices' too, through `Toaster`. With
 * reduced motion it stands still: still a spinner, not a blank.
 */
export function LoadingSpinner({ className }: { readonly className?: string }) {
  return (
    <LoaderCircle aria-hidden="true" className={cn("size-4 motion-safe:animate-spin", className)} />
  );
}

/** Props of {@link Loading}. */
export type LoadingProps = {
  /** Whether the work is going: it shows once it has for {@link LOADING_DELAY_MS}. */
  readonly busy?: boolean;
  /**
   * What's going on, in the app's words, as one string from the catalogue: "Opening your site…",
   * "Adding 3 of 20 pictures…" (UI rules §9.5: never a sentence put together from pieces).
   */
  readonly children: ReactNode;
  /** How far it's got, where that's known, drawn as a bar; the words say it too. */
  readonly count?: { readonly done: number; readonly total: number };
  /** Its look once it shows: until then the status is there, empty and unseen. */
  readonly className?: string;
};

/**
 * That work is going (#1745, UI/UX audit §9.5): the spinner and a line of words, and a bar where
 * the count is known. One look for every busy state in the editor. It shows once the work has been
 * `busy` for {@link LOADING_DELAY_MS}, so quicker work shows nothing flash past. Its status is
 * there from the start, empty, so a screen reader hears the words when they come: one put in with
 * its words already in it often isn't read out.
 */
export function Loading({ busy = true, children, count, className }: LoadingProps) {
  const shown = useShownAfterDelay(busy);
  return (
    <div
      role="status"
      className={
        shown
          ? cn("flex flex-col items-center gap-2 text-sm text-muted-foreground", className)
          : "sr-only"
      }
    >
      {shown ? (
        <>
          <span className="flex items-center gap-2">
            <LoadingSpinner />
            <span>{children}</span>
          </span>
          {count === undefined ? null : (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={count.total}
              aria-valuenow={count.done}
              aria-label={typeof children === "string" ? children : undefined}
              className="h-1 w-40 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full bg-primary transition-[width] motion-reduce:transition-none"
                style={{ width: `${count.total === 0 ? 0 : (100 * count.done) / count.total}%` }}
              />
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
