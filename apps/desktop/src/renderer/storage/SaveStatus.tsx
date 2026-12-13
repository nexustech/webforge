import { Button, PointPopover, useMenuClearance, WithTooltip } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { AutosaveState } from "./autosave.js";

/** Props of {@link SaveStatus}. */
export type SaveStatusProps = {
  readonly status: StoreApi<AutosaveState>;
};

/** What a failed save says, by why it failed. */
function failedKey(failure: AutosaveState["failure"]) {
  switch (failure) {
    // The site's file couldn't be kept as an older version wrote it (#1525).
    case "no-copy":
      return "storage.saveFailed.noCopy";
    // Another site replaced this one in the window: nothing will try again (#2447).
    case "stale-session":
      return "storage.saveFailed.notOpen";
    default:
      return "storage.saveFailed";
  }
}

/**
 * "Saved" or "Saving…" in the title bar (P2), instead of an unsaved-changes dot: a change waiting
 * for its save already counts as saving. While the title bar is narrow (#1195), "Saved" is its
 * tick, its words in its tooltip and still read out; saving keeps its words.
 *
 * A failed save is "Not saved" with a mark in the error colour, as a button (#2447): its message,
 * which says what went wrong and what to do next, is too long for the title bar (two or three
 * lines at 960 px). The message is its tooltip and its description, and a click shows it until
 * dismissed, so it never lives on hover alone. While the title bar is under 1280 px, where the app
 * menu folds too, it's the mark alone, still named "Not saved": its words don't fit beside every
 * other control (dialog-fit's rule 6), as "Saved"'s tick doesn't below 960 px.
 *
 * One live region holds every state, so a screen reader reads out each change, a failure's
 * message included: a region that arrives with its words already in it isn't reliably read.
 */
export function SaveStatus({ status }: SaveStatusProps) {
  const current = useStore(status, (state) => state.status);
  const failure = useStore(status, (state) => state.failure);
  return (
    <div role="status" data-status={current} className="flex items-center">
      {current === "error" ? (
        <SaveFailed message={t(failedKey(failure))} />
      ) : (
        <SavedOrSaving saved={current === "saved"} />
      )}
    </div>
  );
}

/** "Saved", or "Saving…". */
function SavedOrSaving({ saved }: { readonly saved: boolean }) {
  const label = saved ? t("storage.saved") : t("storage.saving");
  return (
    <WithTooltip tooltip={label}>
      <p className="m-0 flex items-center text-sm text-muted-foreground">
        {/* Written out in full: Tailwind finds its classes in the source as they are. */}
        {saved ? <CheckIcon aria-hidden className="size-4 @min-[960px]/title-bar:hidden" /> : null}
        <span className={saved ? "sr-only @min-[960px]/title-bar:not-sr-only" : undefined}>
          {label}
        </span>
      </p>
    </WithTooltip>
  );
}

/** A failed save's status: "Not saved", whose tooltip, description and popover say `message`. */
function SaveFailed({ message }: { readonly message: string }) {
  // How far below the button the popover opens, while it's open.
  const [offset, setOffset] = useState<number | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const described = useId();
  // Below the title bar, as its menus open (#1536): it holds the window's controls.
  const clearance = useMenuClearance();
  return (
    <>
      {/* No tooltip while the popover says it: it would repeat it, and as the top layer take the
          Escape meant for the popover. WithTooltip, as it keeps the button when its tooltip goes
          (Button's own `tooltip` would remount it, and the focus with it). */}
      <WithTooltip tooltip={offset === null ? message : undefined}>
        <Button
          ref={button}
          variant="ghost"
          size="icon"
          // Written out in full: Tailwind finds its classes in the source as they are.
          className="gap-1 text-xs @min-[1280px]/title-bar:w-auto @min-[1280px]/title-bar:px-2"
          aria-describedby={described}
          aria-expanded={offset !== null}
          aria-haspopup="dialog"
          onClick={(event) =>
            setOffset(
              offset === null
                ? Math.max(4, clearance - event.currentTarget.getBoundingClientRect().bottom)
                : null,
            )
          }
        >
          {/* The mark carries the colour, as the title bar's other icons do (UI1): the error red
              is under 4.5:1 as text on the title bar, and 3:1 as a mark (contrast.test.ts). */}
          <CircleAlertIcon aria-hidden className="size-3.5 text-destructive-text" />
          <span className="sr-only @min-[1280px]/title-bar:not-sr-only">
            {t("storage.notSaved")}
          </span>
        </Button>
      </WithTooltip>
      {/* Its description, and what the live region reads out when the save fails. */}
      <span id={described} className="sr-only">
        {message}
      </span>
      <PointPopover
        anchor={button}
        open={offset !== null}
        onOpenChange={(open) => {
          if (!open) setOffset(null);
        }}
        label={t("storage.notSaved")}
        side="bottom"
        sideOffset={offset ?? 4}
        // The focus stays on "Not saved", which shows it and already has the message as its
        // description; the popover holds nothing to focus. Escape still closes it.
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <p className="m-0 max-w-72 text-xs">{message}</p>
      </PointPopover>
    </>
  );
}
