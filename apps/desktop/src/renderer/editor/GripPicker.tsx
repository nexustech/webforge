import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  type MenuPoint,
  MenuPointTrigger,
  useMenuClearance,
} from "@webforge/editor-ui";
import type { CanvasEngine, GripPicker as GripPickerRequest } from "@webforge/engine";
import { t } from "@webforge/i18n/components";
import {
  BOX_SIDES,
  type BoxSide,
  boxValueOf,
  boxWithSides,
  SPACING_TOKENS,
  type SpacingToken,
} from "@webforge/model";
import { useEffect, useRef, useState } from "react";
import type { EditorSession } from "./editor-session.js";
import { writeFieldValue } from "./field-drag.js";
import { fieldTarget } from "./field-target.js";

/** Which of its field's sides the picker sets: its grip's, that and the one across, or all. */
export type GripSides = "side" | "pair" | "every";

/** The side across from each. */
const ACROSS: Readonly<Record<BoxSide, BoxSide>> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** The size choice that leaves a side unset: the element's own spacing, the Edit panel's Default. */
const DEFAULT = "default";

/** Gap between the grip's end and the picker, in CSS pixels. */
const SIDE_OFFSET = 4;

/** What the open picker is for: the grip's request, with its field's label and sides. */
type Shown = {
  readonly request: GripPickerRequest;
  readonly label: string;
  readonly sides: readonly BoxSide[];
};

/** The sides `scope` sets, of the field's `sides`, for a grip on `side`. */
export function sidesOf(
  scope: GripSides,
  side: BoxSide,
  sides: readonly BoxSide[],
): readonly BoxSide[] {
  if (scope === "every") return sides;
  if (scope === "pair" && sides.includes(ACROSS[side])) return [side, ACROSS[side]];
  return [side];
}

/** The scope the keys held chose (the engine's `chosen`): every side, a pair, or the grip's. */
export function scopeOf(chosen: readonly BoxSide[], sides: readonly BoxSide[]): GripSides {
  if (chosen.length > 2 && chosen.length === sides.length) return "every";
  return chosen.length === 2 ? "pair" : "side";
}

/**
 * The picker a spacing grip opens on the canvas (#1830): pressed without a drag, or Enter or Space
 * on it. It shows the side's size for the device shown, in the Edit panel's words, and sets the one
 * chosen as one step, labelled as a drag is. Its sides group starts at what the keys held chose:
 * this side, the side across too (Shift), or every side (Ctrl/Cmd+Shift). Esc closes it with
 * nothing changed, and the focus goes back to the grip.
 */
export function GripPicker({
  engine,
  session,
  flush,
}: {
  readonly engine: CanvasEngine | null;
  readonly session: EditorSession;
  /** Ends a canvas text session before the picker changes the document. */
  readonly flush: () => void;
}) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [scope, setScope] = useState<GripSides>("side");
  // What had the focus when the picker opened (the canvas's frame), and the grip's way back to it:
  // both outlive `shown`, which is cleared before the picker closes.
  const opener = useRef<Element | null>(null);
  const focusGrip = useRef<(() => void) | null>(null);
  const clearance = useMenuClearance();

  useEffect(
    () =>
      engine?.onGripPicker((request) => {
        const { pageId } = session.ui.getState();
        const target = fieldTarget(
          session.history.document.getState(),
          session.library,
          pageId,
          request.nodeId,
        );
        const field = target?.component.fields[request.field];
        if (field?.kind !== "box") return;
        const sides = field.sides ?? BOX_SIDES;
        opener.current = document.activeElement;
        focusGrip.current = request.focusGrip;
        setScope(scopeOf(request.chosen, sides));
        setShown({ request, label: field.label, sides });
      }),
    [engine, session],
  );

  const request = shown?.request;
  const box = boxValueOf(request?.value);
  const size = request === undefined ? undefined : box[request.side];
  // The grip's box, within the window and below the title bar: a grip at the canvas's edge can
  // be past them.
  const at: MenuPoint | null =
    request === undefined
      ? null
      : {
          x: Math.min(Math.max(request.x, 0), window.innerWidth),
          y: Math.min(Math.max(request.y, clearance), window.innerHeight),
        };
  const gripSize =
    request === undefined ? undefined : { width: request.width, height: request.height };

  const choose = (choice: string) => {
    if (shown === null) return;
    const { request: picked, sides } = shown;
    const token = SPACING_TOKENS.find((each) => each === choice);
    writeFieldValue(
      session,
      {
        nodeId: picked.nodeId,
        field: picked.field,
        before: box,
        value: boxWithSides(box, sidesOf(scope, picked.side, sides), token),
      },
      flush,
    );
    setShown(null);
  };

  const pairs = shown?.sides.includes(ACROSS[shown.request.side]) === true;
  const vertical = request?.side === "top" || request?.side === "bottom";
  return (
    <DropdownMenu
      open={shown !== null}
      onOpenChange={(open) => {
        if (!open) setShown(null);
      }}
    >
      <MenuPointTrigger at={at} size={gripSize} />
      <DropdownMenuContent
        // Beside the grip, on its side of the element; flipped past it where there's no room.
        side={request?.side ?? "bottom"}
        align="center"
        sideOffset={SIDE_OFFSET}
        aria-label={
          shown === null
            ? undefined
            : t("canvas.gripPicker.label", {
                field: shown.label,
                side: t(`field.side.${shown.request.side}`),
              })
        }
        aria-labelledby={undefined}
        onCloseAutoFocus={(event) => {
          // Back to the canvas's frame, then to the grip inside it.
          event.preventDefault();
          (opener.current as HTMLElement | null)?.focus?.();
          focusGrip.current?.();
        }}
      >
        <DropdownMenuLabel>{t("canvas.gripPicker.size")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={size ?? DEFAULT} onValueChange={choose}>
          <DropdownMenuRadioItem value={DEFAULT}>
            {t("editPanel.box.default")}
          </DropdownMenuRadioItem>
          {SPACING_TOKENS.map((token: SpacingToken) => (
            <DropdownMenuRadioItem key={token} value={token}>
              {t(`field.spacing.${token}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {pairs ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("canvas.gripPicker.sides")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={scope}
              onValueChange={(next) => {
                if (next === "side" || next === "pair" || next === "every") setScope(next);
              }}
            >
              <DropdownMenuRadioItem value="side" onSelect={(event) => event.preventDefault()}>
                {t("canvas.gripPicker.thisSide")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="pair" onSelect={(event) => event.preventDefault()}>
                {t(vertical ? "canvas.gripPicker.topAndBottom" : "canvas.gripPicker.leftAndRight")}
              </DropdownMenuRadioItem>
              {shown !== null && shown.sides.length > 2 ? (
                <DropdownMenuRadioItem value="every" onSelect={(event) => event.preventDefault()}>
                  {t("canvas.gripPicker.everySide")}
                </DropdownMenuRadioItem>
              ) : null}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
