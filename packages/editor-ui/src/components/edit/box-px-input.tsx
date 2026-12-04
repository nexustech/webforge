import { t } from "@webforge/i18n";
import { BOX_PX_MAX, boxPxOf } from "@webforge/model";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { cn } from "../../lib/cn.js";
import { ErrorText } from "../form/form.js";
import { describedBy, fieldControlClass } from "./field-control.js";
import { useDraft } from "./use-draft.js";

/** The menu items before (`-1`) or after (`1`) `field` in its menu, nearest first. */
function menuItemsBeside(field: HTMLElement, direction: -1 | 1): HTMLElement[] {
  const menu = field.closest('[role="menu"]');
  if (menu === null) return [];
  const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([data-disabled])')];
  const side =
    direction === 1 ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  const beside = items.filter((item) => (field.compareDocumentPosition(item) & side) !== 0);
  return direction === 1 ? beside : beside.reverse();
}

/**
 * A padding or margin side typed in px, in Advanced mode (C4a, #1830), labelled "Size in px". A
 * whole number from 0 to 400 sets it on Enter (and, where `setOnBlur`, as the focus leaves it);
 * anything else sets nothing and says how to put it right. Esc drops what was typed, as a checked
 * text field's does (`useDraft`). The Edit panel's Space fields and the canvas's grip picker both
 * use it. A px it sets may be the one it shows: the sides it sets may hold others, so its caller
 * compares.
 *
 * `inMenu`, in the grip picker: a group in the menu, whose keys stay in it but for Esc (which closes
 * the menu) and the arrows, which go on to the menu's items, so its type-ahead takes nothing typed.
 */
export function BoxPxInput({
  id,
  labelledBy,
  px,
  onSet,
  setOnBlur = false,
  inMenu = false,
  className,
}: {
  readonly id: string;
  /** What it's for, read before its label: the field and side ("Space inside Top"). */
  readonly labelledBy?: string;
  /** The px the sides hold now, if they all hold the same px. */
  readonly px: number | undefined;
  readonly onSet: (px: number) => void;
  readonly setOnBlur?: boolean;
  /** In a menu, opened from one of its items: it takes the focus as it shows. */
  readonly inMenu?: boolean;
  readonly className?: string;
}) {
  const draft = useDraft(px === undefined ? "" : String(px));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inMenu) input.current?.focus();
  }, [inMenu]);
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
      if (inMenu) event.stopPropagation();
      set();
    } else if (event.key === "Escape") {
      if (draft.typed) draft.drop();
    } else if (inMenu && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      event.stopPropagation();
      menuItemsBeside(event.currentTarget, event.key === "ArrowDown" ? 1 : -1)[0]?.focus();
    } else if (inMenu) {
      event.stopPropagation();
    }
  };

  return (
    <div
      className={cn("flex flex-col gap-1", className)}
      {...(inMenu ? { role: "group", "aria-labelledby": labelId } : {})}
    >
      <label id={labelId} htmlFor={id} className="text-2xs text-muted-foreground">
        {t("editPanel.box.pxLabel")}
      </label>
      <input
        ref={input}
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
      <ErrorText id={errorId} className="text-2xs" message={draft.problem ?? undefined} />
    </div>
  );
}
