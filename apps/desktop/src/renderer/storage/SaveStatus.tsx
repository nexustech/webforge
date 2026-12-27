import {
  Button,
  cn,
  PointPopover,
  RoomFor,
  useMenuClearance,
  WithTooltip,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CheckIcon, CircleAlertIcon, LoaderCircleIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { SaveStatusFit } from "../shell/title-bar-fit.js";
import type { AutosaveState } from "./autosave.js";

/** Props of {@link SaveStatus}. */
export type SaveStatusProps = SaveStatusFit & {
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
 * for its save already counts as saving. Where the title bar has no room for its `words` (#1195,
 * #2515), either is its mark, its words in its tooltip and still read out. The two take the same
 * room, in words or as marks, so an ordinary edit moves nothing beside them.
 *
 * A failed save is "Not saved" with a mark in the error colour, as a button (#2447): its message,
 * which says what went wrong and what to do next, is too long for the title bar (two or three
 * lines at 960 px). The message is its tooltip and its description, and a click shows it until
 * dismissed, so it never lives on hover alone. The mark has "Not saved" beside it where there's
 * room for its `words` (#2514), and is named by them where there isn't.
 *
 * One live region holds every state, so a screen reader reads out each change, a failure's
 * message included: a region that arrives with its words already in it isn't reliably read.
 */
export function SaveStatus({ status, words, onFailed }: SaveStatusProps) {
  const current = useStore(status, (state) => state.status);
  const failure = useStore(status, (state) => state.failure);
  const failed = current === "error";
  // Before paint, so the bar is fitted to the longer words before they're seen.
  useLayoutEffect(() => onFailed(failed), [failed, onFailed]);
  return (
    <div role="status" data-status={current} className="flex items-center">
      {failed ? (
        <SaveFailed message={t(failedKey(failure))} words={words} />
      ) : (
        <SavedOrSaving saved={current === "saved"} words={words} />
      )}
    </div>
  );
}

/**
 * A mark's box, the same for each status: 24 px wide, the least a button may be, as the title bar
 * has under 30 px to spare at 960 px (#2515).
 */
const MARK_BOX = "h-7 w-6 justify-center";

/** "Saved", or "Saving…": as wide as the longer in words, and as "Not saved" is as a mark. */
function SavedOrSaving({ saved, words }: { readonly saved: boolean; readonly words: boolean }) {
  const [label, other] = saved
    ? [t("storage.saved"), t("storage.saving")]
    : [t("storage.saving"), t("storage.saved")];
  // Still, not spinning: every edit is saved, and none should set something moving.
  const Mark = saved ? CheckIcon : LoaderCircleIcon;
  return (
    <WithTooltip tooltip={label}>
      <p
        className={cn(
          "m-0 flex items-center text-sm whitespace-nowrap text-muted-foreground",
          words ? "px-1.5" : MARK_BOX,
        )}
      >
        {words ? null : <Mark aria-hidden className="size-4" />}
        {/* The same element in either form: a live region reads out words put into it. */}
        <RoomFor room={other} className={words ? "" : "sr-only"}>
          {label}
        </RoomFor>
      </p>
    </WithTooltip>
  );
}

/** A failed save's status: "Not saved", whose tooltip, description and popover say `message`. */
function SaveFailed({ message, words }: { readonly message: string; readonly words: boolean }) {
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
          className={words ? "w-auto gap-1.5 px-1.5" : MARK_BOX}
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
              is under 4.5:1 as text on the title bar, and 3:1 as a mark (contrast.test.ts). Its
              words are in the bar's own text colour. */}
          <CircleAlertIcon aria-hidden className="size-3.5 text-destructive-text" />
          <span className={words ? undefined : "sr-only"}>{t("storage.notSaved")}</span>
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
