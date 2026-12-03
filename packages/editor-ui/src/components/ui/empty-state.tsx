import type { ComponentType, ReactNode } from "react";
import { cn } from "../../lib/cn.js";

/** Props of {@link EmptyState}. */
export type EmptyStateProps = {
  /** What's empty, and the next step: "This page has no sections yet. Add one from…". */
  readonly children: ReactNode;
  /** A Lucide icon over the text, for a panel's whole empty state. */
  readonly icon?: ComponentType<{ readonly className?: string; readonly "aria-hidden"?: boolean }>;
  /** The next step as a button, under the text. */
  readonly action?: ReactNode;
  readonly className?: string;
};

/**
 * What a panel or list says when it has nothing to show (#1012, UI/UX audit §6.6): one look for
 * every empty state, the text centred and muted, with an optional icon over it and an action under
 * it. The text says what's missing and where to go next.
 */
export function EmptyState({ children, icon: Icon, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2 px-3 py-4 text-center text-xs text-muted-foreground",
        className,
      )}
    >
      {Icon === undefined ? null : <Icon aria-hidden className="size-5" />}
      <p className="m-0 max-w-72 text-balance">{children}</p>
      {action}
    </div>
  );
}

/** Props of {@link LiveEmptyState}. */
export type LiveEmptyStateProps = EmptyStateProps & {
  /** Whether there's nothing to show: the empty state is shown only then. */
  readonly empty: boolean;
};

/**
 * An {@link EmptyState} a screen reader hears as it appears, as when a search finds nothing (UI
 * rules §8.1): its status region stays on the page while there are results, and the empty state is
 * put in it, as many screen readers announce only a change inside a region already there. While
 * it's empty the region is visually hidden (`sr-only`: out of the flow, still in the accessibility
 * tree), so it adds no gap to the list or column it sits in; it's never `display: contents`, which
 * Chromium has dropped live regions' roles for. The words are on the page once, in the region.
 */
export function LiveEmptyState({ empty, ...props }: LiveEmptyStateProps) {
  return (
    <div role="status" className="empty:sr-only">
      {empty ? <EmptyState {...props} /> : null}
    </div>
  );
}
