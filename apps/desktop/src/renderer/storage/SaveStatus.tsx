import { Button, PointPopover, useMenuClearance, WithTooltip } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CheckIcon, InfoIcon } from "lucide-react";
import { useId, useState } from "react";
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
 * A failed save is "Not saved" with a mark in the error colour, as a button (#2447): its message, which says
 * what went wrong and what to do next, is too long for the title bar (two or three lines at 960 px).
 * The message is its tooltip and its description, and a click shows it until dismissed, so it
 * never lives on hover alone.
 */
export function SaveStatus({ status }: SaveStatusProps) {
  const current = useStore(status, (state) => state.status);
  const failure = useStore(status, (state) => state.failure);
  if (current === "error") {
    return <SaveFailed message={t(failedKey(failure))} />;
  }
  const label = current === "saved" ? t("storage.saved") : t("storage.saving");
  const saved = current === "saved";
  return (
    <WithTooltip tooltip={label}>
      <p
        className="m-0 flex items-center text-sm text-muted-foreground"
        role="status"
        data-status={current}
      >
        {/* Written out in full: Tailwind finds its classes in the source as they are. */}
        {saved ? <CheckIcon aria-hidden className="size-4 @min-[960px]/title-bar:hidden" /> : null}
        <span className={saved ? "sr-only @min-[960px]/title-bar:not-sr-only" : undefined}>
          {label}
        </span>
      </p>
    </WithTooltip>
  );
}

/** A failed save's status: "Not saved", whose tooltip and popover say `message`. */
function SaveFailed({ message }: { readonly message: string }) {
  const [shown, setShown] = useState<DOMRect | null>(null);
  const described = useId();
  // Below the title bar, as its menus open (#1536): it holds the window's controls.
  const clearance = useMenuClearance();
  return (
    <div role="status" data-status="error" className="flex items-center">
      <WithTooltip tooltip={message}>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1"
          aria-describedby={described}
          aria-expanded={shown !== null}
          aria-haspopup="dialog"
          onClick={(event) => setShown(event.currentTarget.getBoundingClientRect())}
        >
          {/* The mark carries the colour, as the title bar's other icons do (UI1): the error red
              is under 4.5:1 as text on the title bar, and 3:1 as a mark (contrast.test.ts). */}
          <InfoIcon aria-hidden className="size-3.5 text-destructive-text" />
          {t("storage.notSaved")}
        </Button>
      </WithTooltip>
      {/* Its description whenever it has the focus, not only while the tooltip shows. */}
      <span id={described} hidden>
        {message}
      </span>
      {shown === null ? null : (
        <PointPopover
          at={{ x: shown.left, y: shown.top }}
          size={{ width: shown.width, height: shown.height }}
          open
          onOpenChange={(open) => {
            if (!open) setShown(null);
          }}
          label={t("storage.notSaved")}
          side="bottom"
          sideOffset={Math.max(4, clearance - shown.bottom)}
        >
          <p className="m-0 max-w-72 text-xs">{message}</p>
        </PointPopover>
      )}
    </div>
  );
}
