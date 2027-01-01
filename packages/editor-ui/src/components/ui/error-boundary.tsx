import { TriangleAlertIcon } from "lucide-react";
import { Component, type ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { Button } from "./button.js";

/** Props of {@link ErrorBoundary}. */
export type ErrorBoundaryProps = {
  readonly children: ReactNode;
  /** Shown instead of `children` once they throw while rendering; `reset` tries them again. */
  readonly fallback: (reset: () => void) => ReactNode;
};

type ErrorBoundaryState = { readonly failed: boolean };

/**
 * Keeps an error inside one part of the editor (R3): when `children` throw while rendering, it
 * shows `fallback` in their place and the rest of the window keeps working. It only catches; the
 * React root's `onCaughtError` reports the error. React has no hook for this, so it is the editor's
 * one class component.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  private readonly reset = () => this.setState({ failed: false });

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback(this.reset) : this.props.children;
  }
}

/** Props of {@link ErrorFallback}. */
export type ErrorFallbackProps = {
  /** What went wrong. Never that the work is saved: it may not be. */
  readonly message: string;
  /** The button that tries again, such as "Reload panel". */
  readonly actionLabel: string;
  readonly onAction: () => void;
  /** On one line, in a toolbar's place; else in a column, in the middle of a panel's. */
  readonly line?: boolean;
};

/** What a part of the editor shows instead of itself after an error ({@link ErrorBoundary}). */
export function ErrorFallback({
  message,
  actionLabel,
  onAction,
  line = false,
}: ErrorFallbackProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex h-full items-center text-xs",
        // On whatever the toolbar sits on, in its text colour: muted text isn't readable on it.
        line
          ? "gap-2 px-2 whitespace-nowrap"
          : "flex-col justify-center gap-3 bg-panel p-4 text-center text-muted-foreground",
      )}
    >
      <TriangleAlertIcon
        aria-hidden
        className={cn("shrink-0 text-warning", line ? "size-4" : "size-5")}
      />
      <p className={line ? "m-0" : "max-w-64"}>{message}</p>
      {/* On a toolbar, a control's edge: a panel's quiet one hardly shows there (UI rules §3). */}
      <Button
        size="sm"
        variant="outline"
        className={line ? "border-control-edge" : undefined}
        onClick={onAction}
      >
        {actionLabel}
      </Button>
    </div>
  );
}
