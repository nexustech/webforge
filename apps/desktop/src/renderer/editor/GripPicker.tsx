import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  MenuPointTrigger,
  menuPointWithin,
  useMenuClearance,
} from "@webforge/editor-ui";
import type { CanvasEngine, GripPicker as GripPickerRequest } from "@webforge/engine";
import { t } from "@webforge/i18n/components";
import {
  type BoxScope,
  boxValueOf,
  boxWithSides,
  OPPOSITE_SIDE,
  SPACING_TOKENS,
  sameJson,
  sidesFor,
} from "@webforge/model";
import { useEffect, useState } from "react";
import type { EditorSession } from "./editor-session.js";
import { changeField } from "./field-change.js";

/** The size choice that leaves a side unset: the element's own spacing, the Edit panel's Default. */
const DEFAULT = "default";

/** Gap between the grip and the picker, in CSS pixels. */
const SIDE_OFFSET = 4;

/** A sides choice keeps the picker open, for the size. */
const keepOpen = (event: Event) => event.preventDefault();

/** The picker's request, the sides it sets, and whether it shows: closing keeps the request. */
type Shown = {
  readonly request: GripPickerRequest;
  readonly scope: BoxScope;
  readonly open: boolean;
};

/**
 * The picker a spacing grip opens on the canvas (#1830): pressed without a drag, or Enter or Space
 * on it. It shows the side's size for the device shown, in the Edit panel's words, and sets the one
 * chosen as one step, labelled as the Edit panel labels it. Its sides group starts at what the keys
 * held chose: this side, the side across too (Shift), or every side (Ctrl/Cmd+Shift). Esc closes it
 * with nothing changed, and the focus goes back to the grip.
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
  const clearance = useMenuClearance();

  useEffect(
    () =>
      engine?.onGripPicker((request) => {
        // Every side, of a field with two, is the pair: the picker offers no third choice there.
        const every = request.scope === "every" && request.sides.length <= 2;
        setShown({ request, scope: every ? "pair" : request.scope, open: true });
      }),
    [engine],
  );

  if (shown === null) return null;
  const { request, scope } = shown;
  const box = boxValueOf(request.value);
  const vertical = request.side === "top" || request.side === "bottom";
  const pairs = request.sides.includes(OPPOSITE_SIDE[request.side]);

  const choose = (choice: string) => {
    const token = SPACING_TOKENS.find((each) => each === choice);
    const next = boxWithSides(box, sidesFor(scope, request.side, request.sides), token);
    // The sizes it shows already, on Tablet or Mobile maybe the Desktop's: no step, and no
    // override equal to what the device has anyway.
    if (!sameJson(next, box)) changeField(session, flush, request.nodeId, request.field, next);
    setShown({ ...shown, open: false });
  };

  return (
    <DropdownMenu
      open={shown.open}
      onOpenChange={(open) => {
        if (!open) setShown({ ...shown, open: false });
      }}
    >
      {/* The grip's box, within the window and below the title bar: a grip at the canvas's edge
          can be past them. */}
      <MenuPointTrigger at={menuPointWithin(request, clearance)} size={request} />
      <DropdownMenuContent
        // Beside the grip, on its side of the element; flipped past it where there's no room.
        side={request.side}
        align="center"
        sideOffset={SIDE_OFFSET}
        aria-label={t("canvas.gripPicker.label", {
          field: request.label,
          side: t(`field.side.${request.side}`),
        })}
        aria-labelledby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          request.focusGrip();
          // Nothing kept of the canvas once it's closed.
          setShown(null);
        }}
      >
        <DropdownMenuLabel>{t("canvas.gripPicker.size")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={box[request.side] ?? DEFAULT} onValueChange={choose}>
          <DropdownMenuRadioItem value={DEFAULT}>
            {t("editPanel.box.default")}
          </DropdownMenuRadioItem>
          {SPACING_TOKENS.map((token) => (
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
                if (next === "side" || next === "pair" || next === "every") {
                  setShown({ ...shown, scope: next });
                }
              }}
            >
              <DropdownMenuRadioItem value="side" onSelect={keepOpen}>
                {t("canvas.gripPicker.thisSide")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="pair" onSelect={keepOpen}>
                {t(vertical ? "canvas.gripPicker.topAndBottom" : "canvas.gripPicker.leftAndRight")}
              </DropdownMenuRadioItem>
              {request.sides.length > 2 ? (
                <DropdownMenuRadioItem value="every" onSelect={keepOpen}>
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
