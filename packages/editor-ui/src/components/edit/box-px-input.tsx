import { t } from "@webforge/i18n";
import { BOX_PX_MAX, boxPxOf } from "@webforge/model";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.js";
import { ErrorText } from "../form/form.js";
import { describedBy, fieldControlClass } from "./field-control.js";

/**
 * A padding or margin side typed in px, in Advanced mode (C4a, #1830): labelled "Size in px", set on
 * Enter (and, where `setOnBlur`, as the focus leaves it). A whole number from 0 to 400 sets it;
 * anything else sets nothing and says how to put it right. The Edit panel's Space fields and the
 * canvas's grip picker both use it.
 *
 * Its keys stay in it, but for Esc and Tab, so a menu holding it doesn't take them for its own. A
 * px it sets may be the one it shows: the sides it sets may hold others, so its caller compares.
 */
export function BoxPxInput({
  id,
  labelledBy,
  px,
  onSet,
  setOnBlur = false,
  focusOnShow = false,
  className,
}: {
  readonly id: string;
  /** What it's for, read before its label: the field and side ("Space inside Top"). */
  readonly labelledBy?: string;
  /** The px the sides hold now, if they all hold the same px. */
  readonly px: number | undefined;
  readonly onSet: (px: number) => void;
  readonly setOnBlur?: boolean;
  /** Takes the focus as it shows: opened from a menu item, for the keyboard. */
  readonly focusOnShow?: boolean;
  readonly className?: string;
}) {
  const shown = px === undefined ? "" : String(px);
  const [typed, setTyped] = useState({ text: shown, wrong: false, for: shown });
  // Another value (Undo, another side) starts it afresh, its message gone.
  const fresh = typed.for === shown;
  const text = fresh ? typed.text : shown;
  const wrong = fresh && typed.wrong;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusOnShow) input.current?.focus();
  }, [focusOnShow]);
  const errorId = `${id}-error`;

  const set = () => {
    const next = boxPxOf(text);
    setTyped({ text, wrong: next === undefined, for: shown });
    if (next !== undefined) onSet(next);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" || event.key === "Tab") return;
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      set();
    }
  };

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label id={`${id}-label`} htmlFor={id} className="text-2xs text-muted-foreground">
        {t("editPanel.box.pxLabel")}
      </label>
      <input
        ref={input}
        id={id}
        type="text"
        inputMode="numeric"
        className={cn(fieldControlClass, "w-20")}
        value={text}
        aria-labelledby={labelledBy === undefined ? undefined : `${labelledBy} ${id}-label`}
        aria-invalid={wrong || undefined}
        aria-describedby={describedBy(wrong ? errorId : undefined)}
        onChange={(event) => {
          setTyped({ text: event.currentTarget.value, wrong: false, for: shown });
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (setOnBlur && text !== shown) set();
        }}
      />
      <ErrorText
        id={errorId}
        className="text-2xs"
        message={wrong ? t("editPanel.box.pxError", { max: String(BOX_PX_MAX) }) : undefined}
      />
    </div>
  );
}
