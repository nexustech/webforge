import { Button, PointPopover, RoomFor, WithTooltip } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CircleAlertIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { CommitFailure } from "../../shared/ipc/project.js";
import type { AutosaveState } from "./autosave.js";

/** Props of {@link SaveStatus}. */
export type SaveStatusProps = {
  readonly status: StoreApi<AutosaveState>;
};

/** What a failed save says, by why it failed: only what autosave tries again says it will. */
const FAILED_KEYS = {
  unknown: "storage.saveFailed",
  // The site's file couldn't be kept as an older version wrote it (#1525).
  "no-copy": "storage.saveFailed.noCopy",
  // Another site replaced this one in the window (#2447).
  "stale-session": "storage.saveFailed.notOpen",
  "no-site": "storage.saveFailed.noSite",
  "read-only": "storage.saveFailed.readOnly",
  invalid: "storage.saveFailed.invalid",
} as const satisfies Record<CommitFailure, string>;

/**
 * "Saved" or "Saving…" in the title bar's second row (P2), instead of an unsaved-changes dot: a
 * change waiting for its save already counts as saving. Always in words (UR-16), and always as wide
 * as the longest of them, so no edit and no failed save moves what's beside it.
 *
 * A failed save is "Not saved" with a mark in the error colour, as a button (#2447): its message,
 * which says what went wrong and what to do next, is too long for the row (two or three lines at
 * 960 px). The message is its tooltip and its description, and a click shows it until dismissed, so
 * it never lives on hover alone.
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
        <SaveFailed message={t(FAILED_KEYS[failure ?? "unknown"])} />
      ) : (
        <SavedOrSaving saved={current === "saved"} />
      )}
    </div>
  );
}

/** "Saved", or "Saving…": as wide as the longer, and as "Not saved" with its mark. */
function SavedOrSaving({ saved }: { readonly saved: boolean }) {
  const [label, other] = saved
    ? [t("storage.saved"), t("storage.saving")]
    : [t("storage.saving"), t("storage.saved")];
  return (
    // Its type is the "Not saved" button's, so the room kept for that is its size: the mark's
    // width and the gap after it (`pl-5`), then its words.
    <p className="m-0 px-1.5 text-sm font-medium whitespace-nowrap">
      <RoomFor room={t("storage.notSaved")} className="before:pl-5">
        <RoomFor room={other}>{label}</RoomFor>
      </RoomFor>
    </p>
  );
}

/** A failed save's status: "Not saved", whose tooltip, description and popover say `message`. */
function SaveFailed({ message }: { readonly message: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const described = useId();
  return (
    <>
      {/* No tooltip while the popover says it: it would repeat it, and as the top layer take the
          Escape meant for the popover. WithTooltip, as it keeps the button when its tooltip goes
          (Button's own `tooltip` would remount it, and the focus with it). */}
      <WithTooltip tooltip={open ? undefined : message}>
        <Button
          ref={button}
          variant="ghost"
          size="icon"
          className="w-auto gap-1.5 px-1.5"
          aria-describedby={described}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen(!open)}
        >
          {/* The mark carries the colour, as the title bar's other icons do (UI1): the error red
              is under 4.5:1 as text on its second row, and 3:1 as a mark (contrast.test.ts). Its
              words are in the row's own text colour. */}
          <CircleAlertIcon aria-hidden className="size-3.5 text-destructive-text" />
          <span>{t("storage.notSaved")}</span>
        </Button>
      </WithTooltip>
      {/* Its description, and what the live region reads out when the save fails. */}
      <span id={described} className="sr-only">
        {message}
      </span>
      <PointPopover
        anchor={button}
        open={open}
        onOpenChange={setOpen}
        label={t("storage.notSaved")}
        side="bottom"
        sideOffset={4}
        // The focus stays on "Not saved", which shows it and already has the message as its
        // description; the popover holds nothing to focus. Escape still closes it.
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <p className="m-0 max-w-72 text-xs">{message}</p>
      </PointPopover>
    </>
  );
}
