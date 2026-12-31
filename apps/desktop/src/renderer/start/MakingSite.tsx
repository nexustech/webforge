import { BusyButton, cn, useShownAfterDelay } from "@webforge/editor-ui";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { type ComponentProps, useEffect, useRef } from "react";
import type { SiteOpeningWait } from "./open-site.js";

// What New Site and Start a Site share while main makes the site (#3162): they stay as they are,
// held, until it answers, so a cancel or a failure loses nothing typed or chosen.

/** Props of a form that makes a site, about what became of its Create. */
export type MakingProps = {
  /**
   * What Create is waiting for, while main is asked: the system's Save window, the question about
   * the open site's unsaved changes, or the site being made. Left out while nothing is.
   */
  readonly making?: SiteOpeningWait | undefined;
  /** Why the last Create made no site: a new object each time, so the same words show again. */
  readonly refused?: { readonly message: string } | undefined;
};

/** Why the form is held, in the words of what it's waiting for; `false` while it isn't. */
export function heldBy(making: SiteOpeningWait | undefined): false | DisabledReasonText {
  if (making === undefined) return false;
  if (making === "file") return reason("newSite.making.save");
  return making === "unsaved" ? reason("newSite.making.unsaved") : reason("newSite.making.wait");
}

/**
 * Beside the buttons: what the form is waiting for, or why no site was made. The system's windows
 * can open behind {appName}'s, so what to look for is said at once; that the site is being made,
 * only once it has taken a while.
 */
export function MakingStatus({ making, refused }: MakingProps) {
  const slow = useShownAfterDelay(making === "main");
  const waiting = making === "main" && !slow ? undefined : making;
  const words = "m-0 flex min-h-7 min-w-0 flex-1 items-center text-xs";
  if (making === undefined && refused !== undefined) {
    return (
      <p role="alert" className={cn(words, "text-destructive-text")}>
        {refused.message}
      </p>
    );
  }
  return (
    // There from the start, so a screen reader hears the words as they come.
    <p role="status" className={waiting === undefined ? "sr-only" : cn(words, "text-foreground")}>
      {waiting === undefined
        ? null
        : t(
            waiting === "file"
              ? "newSite.making.save"
              : waiting === "unsaved"
                ? "newSite.making.unsaved"
                : "newSite.making",
          )}
    </p>
  );
}

/**
 * The form's Create: busy once making the site has taken a while, and off meanwhile, saying what
 * it's waiting for. It takes the focus as the form is held, as its fields can't keep it, and has it
 * back when the form is free again.
 */
export function CreateSiteButton({
  making,
  unavailable = false,
  ...props
}: Omit<ComponentProps<typeof BusyButton>, "busy" | "ref"> & Pick<MakingProps, "making">) {
  const button = useRef<HTMLButtonElement>(null);
  const held = heldBy(making);
  const busy = useShownAfterDelay(making === "main");
  const isHeld = held !== false;
  const wasHeld = useRef(isHeld);
  useEffect(() => {
    if (wasHeld.current === isHeld) return;
    wasHeld.current = isHeld;
    button.current?.focus();
  }, [isHeld]);
  return (
    <BusyButton ref={button} busy={busy} unavailable={isHeld ? held : unavailable} {...props} />
  );
}
