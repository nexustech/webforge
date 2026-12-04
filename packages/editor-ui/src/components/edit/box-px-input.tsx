import { t } from "@webforge/i18n";
import { BOX_PX_MAX, boxPxOf } from "@webforge/model";
import type { KeyboardEvent } from "react";
import { cn } from "../../lib/cn.js";
import { ErrorText } from "../form/form.js";
import { describedBy, fieldControlClass } from "./field-control.js";
import { useDraft } from "./use-draft.js";

/**
 * A padding or margin side typed in px, in Advanced mode (C4a, #1830), labelled "Size in px". A
 * whole number from 0 to 400 sets it on Enter (and, where `setOnBlur`, as the focus leaves it);
 * anything else sets nothing and says how to put it right. Esc drops what was typed, as a checked
 * text field's does (`useDraft`). The Edit panel's Space fields and the canvas's grip picker (in a
 * popover: a menu holds only its items) both use it. A px it sets may be the one it shows: the
 * sides it sets may hold others, so its caller compares.
 */
export function BoxPxInput({
  id,
  labelledBy,
  px,
  onSet,
  setOnBlur = false,
  reserveError = false,
  className,
}: {
  readonly id: string;
  /** What it's for, read before its label: the field and side ("Space inside Top"). */
  readonly labelledBy?: string;
  /** The px the sides hold now, if they all hold the same px. */
  readonly px: number | undefined;
  readonly onSet: (px: number) => void;
  readonly setOnBlur?: boolean;
  /**
   * Keeps a line for its message while there's none, so a popover holding it keeps its height,
   * and its place, as the message comes and goes.
   */
  readonly reserveError?: boolean;
  readonly className?: string;
}) {
  const draft = useDraft(px === undefined ? "" : String(px));
  const errorId = `${id}-error`;
  const labelId = `${id}-label`;

  const set = () => {
    const next = boxPxOf(draft.text);
    if (next === undefined) {
      draft.refuse(t("editPanel.box.pxError", { max: String(BOX_PX_MAX) }));
    } else {
      draft.drop();
      onSet(next);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      set();
    } else if (event.key === "Escape" && draft.typed) {
      draft.drop();
    }
  };

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label id={labelId} htmlFor={id} className="text-2xs text-muted-foreground">
        {t("editPanel.box.pxLabel")}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        className={cn(fieldControlClass, "w-20")}
        value={draft.text}
        aria-labelledby={labelledBy === undefined ? undefined : `${labelledBy} ${labelId}`}
        aria-invalid={draft.problem !== null || undefined}
        aria-describedby={describedBy(draft.problem === null ? undefined : errorId)}
        onChange={(event) => draft.type(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (setOnBlur && draft.typed) set();
        }}
      />
      <ErrorText
        id={errorId}
        className="text-2xs"
        message={draft.problem ?? undefined}
        reserve={reserveError}
      />
    </div>
  );
}
