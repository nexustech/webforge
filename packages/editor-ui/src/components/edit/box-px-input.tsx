import { t } from "@webforge/i18n";
import { BOX_PX_MAX, boxPxOf } from "@webforge/model";
import type { KeyboardEvent } from "react";
import { cn } from "../../lib/cn.js";
import { ErrorText } from "../form/form.js";
import { describedBy } from "../ui/field-control.js";
import { Input } from "../ui/input.js";
import { RoomFor } from "../ui/room-for.js";
import { useDraft } from "./use-draft.js";

/**
 * A padding or margin side typed in px, in Advanced mode (C4a, #1830), labelled "Size in px". A
 * whole number from 0 to 400 sets it on Enter (and, where `setOnBlur`, as the focus leaves it);
 * anything else sets nothing and says how to put it right. Esc drops what was typed, as a checked
 * text field's does (`useDraft`). The Edit panel's Space fields and the canvas's grip picker (in a
 * popover: a menu holds only its items) both use it. A px it sets may be the one it shows: the
 * sides it sets may hold others, so its caller compares.
 *
 * Under it, the range it takes, before anything is typed (#1945), in the line a problem then takes,
 * sized for the problem's words, so the popover keeps its size and place. The Edit panel says the
 * range in the field's help line instead, once for every side (`hint={false}`), and shows only a
 * problem there.
 */
export function BoxPxInput({
  id,
  labelledBy,
  px,
  onSet,
  setOnBlur = false,
  hint = true,
  describedBy: also,
  className,
}: {
  readonly id: string;
  /** What it's for, read before its label: the field and side ("Space inside Top"). */
  readonly labelledBy?: string;
  /** The px the sides hold now, if they all hold the same px. */
  readonly px: number | undefined;
  readonly onSet: (px: number) => void;
  readonly setOnBlur?: boolean;
  /** Shows the range it takes under it while there's no problem; the problem replaces it. */
  readonly hint?: boolean;
  /** What else describes it, read before the range or the problem: the sides it sets. */
  readonly describedBy?: string;
  readonly className?: string;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const labelId = `${id}-label`;
  const max = String(BOX_PX_MAX);
  const pxError = t("editPanel.box.pxError", { max });

  const stored = px === undefined ? "" : String(px);
  const draft = useDraft(
    stored,
    (text) => {
      const next = boxPxOf(text);
      if (next === undefined) return { refused: pxError };
      onSet(next);
      return { holds: String(next) };
    },
    // Clicking away from the grip picker drops what it holds, so closing the window does too.
    { onlyOnEnter: !setOnBlur },
  );
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      draft.set(draft.text);
    } else if (event.key === "Escape" && draft.typed) {
      draft.drop();
    }
  };

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label id={labelId} htmlFor={id} className="text-2xs text-muted-foreground">
        {t("editPanel.box.pxLabel")}
      </label>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        className="w-20"
        value={draft.text}
        aria-labelledby={labelledBy === undefined ? undefined : `${labelledBy} ${labelId}`}
        aria-invalid={draft.problem !== null || undefined}
        aria-describedby={describedBy(
          also,
          draft.problem !== null ? errorId : hint ? hintId : undefined,
        )}
        onChange={(event) => draft.type(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (setOnBlur) draft.set();
        }}
      />
      {hint ? (
        // The range, or a problem in its place, with room for the problem's words: the popover
        // holding it keeps its size and place, the field still under the pointer, as they swap
        // (#1945).
        <RoomFor as="div" room={pxError} className="text-2xs">
          {draft.problem === null ? (
            <p id={hintId} className="m-0 text-muted-foreground">
              {t("editPanel.box.pxRange", { max })}
            </p>
          ) : (
            <ErrorText id={errorId} className="text-2xs" message={draft.problem} />
          )}
        </RoomFor>
      ) : (
        <ErrorText id={errorId} className="text-2xs" message={draft.problem ?? undefined} />
      )}
    </div>
  );
}
