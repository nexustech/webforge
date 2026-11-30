import { t } from "@webforge/i18n";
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
 * and at once when it ends, so a busy state shows only for work that takes a while.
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
  return shown;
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
  /** What's going on, in the app's words: "Opening your site…". */
  readonly children: ReactNode;
  /** How far it's got, where that's known: drawn as a bar, and said as "3 of 20". */
  readonly count?: { readonly done: number; readonly total: number };
  readonly className?: string;
};

/**
 * That work is going (#1745, UI/UX audit §9.5): the spinner and a line of words, as a status a
 * screen reader hears, and a bar where the count is known. One look for every busy state in the
 * editor; a caller that should wait {@link LOADING_DELAY_MS} first draws it once
 * {@link useShownAfterDelay} says so.
 */
export function Loading({ children, count, className }: LoadingProps) {
  return (
    <div
      role="status"
      className={cn("flex flex-col items-center gap-2 text-sm text-muted-foreground", className)}
    >
      <span className="flex items-center gap-2">
        <LoadingSpinner />
        <span>
          {children}
          {count === undefined ? null : ` ${t("ui.loading.count", { ...count })}`}
        </span>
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
    </div>
  );
}
