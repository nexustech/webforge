import {
  BoxPxInput,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  MenuPointTrigger,
  menuPointWithin,
  POPOVER_EDGE_ROOM,
  PointPopover,
  useEditorLevel,
  useMenuClearance,
} from "@webforge/editor-ui";
import type { CanvasEngine, GripPicker as GripPickerRequest } from "@webforge/engine";
import { boxPxName } from "@webforge/i18n";
import { t } from "@webforge/i18n/components";
import {
  BOX_CUSTOM,
  BOX_DEFAULT,
  type BoxScope,
  type BoxSize,
  boxChoiceOf,
  boxSizeOfChoice,
  boxSizePx,
  boxValueOf,
  boxWithSides,
  OPPOSITE_SIDE,
  SPACING_TOKENS,
  sameJson,
  sidesFor,
} from "@webforge/model";
import { useEffect, useId, useState } from "react";
import type { EditorSession } from "./editor-session.js";
import { changeField } from "./field-change.js";

/** Gap between the grip and the picker, in CSS pixels. */
const SIDE_OFFSET = 4;

/** A sides choice keeps the picker open, for the size. */
const keepOpen = (event: Event) => event.preventDefault();

/**
 * The picker's request, the sides it sets, whether it shows (closing keeps the request), and
 * whether it shows its px field (Advanced mode) in place of its menu.
 */
type Shown = {
  readonly request: GripPickerRequest;
  readonly scope: BoxScope;
  readonly open: boolean;
  readonly typing: boolean;
};

/**
 * The picker a spacing grip opens on the canvas (#1830): pressed without a drag, or Enter or Space
 * on it. It shows the side's size for the device shown, in the Edit panel's words, and sets the one
 * chosen as one step, labelled as the Edit panel labels it. Its sides group starts at what the keys
 * held chose: this side, the side across too (Shift), or every side (Ctrl/Cmd+Shift). Esc closes it
 * with nothing changed, and the focus goes back to the grip.
 *
 * In Advanced mode it also takes px (C4a): "Size in px…" swaps the menu for a popover in its place
 * with a px field, as a menu holds only its items (axe's aria-required-children, #1943's review).
 * Enter sets the sides chosen in the menu, which it names over its field in the menu's words
 * ("Sets Top and Bottom", #1945); Esc closes it. A side that holds px shows checked as
 * "Custom (13 px)", or "Custom" with no px in Simple mode (UI rules §8.3).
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
  const advanced = useEditorLevel() === "advanced";
  const pxId = useId();

  useEffect(
    () =>
      engine?.onGripPicker((request) => {
        // Every side, of a field with two, is the pair: the picker offers no third choice there.
        const every = request.scope === "every" && request.sides.length <= 2;
        setShown({ request, scope: every ? "pair" : request.scope, open: true, typing: false });
      }),
    [engine],
  );

  if (shown === null) return null;
  const { request, scope } = shown;
  const box = boxValueOf(request.value);
  const vertical = request.side === "top" || request.side === "bottom";
  const pairs = request.sides.includes(OPPOSITE_SIDE[request.side]);
  const size = box[request.side];
  const px = boxSizePx(size);
  const at = menuPointWithin(request, clearance);
  const sideName = t(`field.side.${request.side}`);
  const label = t("canvas.gripPicker.label", { field: request.label, side: sideName });
  /** The sides chosen, as the menu names them: the side's own name for This Side. */
  const sidesName =
    scope === "side"
      ? sideName
      : scope === "every"
        ? t("canvas.gripPicker.everySide")
        : t(vertical ? "canvas.gripPicker.topAndBottom" : "canvas.gripPicker.leftAndRight");
  /** Closes it, the focus back on the grip, nothing kept of the canvas. */
  const closed = (event: Event) => {
    event.preventDefault();
    request.focusGrip();
    setShown(null);
  };

  /** Sets the sides chosen to `next`, a size, px or Default, and closes. */
  const set = (next: BoxSize | undefined) => {
    const value = boxWithSides(box, sidesFor(scope, request.side, request.sides), next);
    // The sizes it shows already, on Tablet or Mobile maybe the Desktop's: no step, and no
    // override equal to what the device has anyway.
    if (!sameJson(value, box)) changeField(session, flush, request.nodeId, request.field, value);
    setShown({ ...shown, open: false });
  };
  const choose = (choice: string) => {
    // Custom is checked already: it sets nothing.
    if (choice === BOX_CUSTOM) setShown({ ...shown, open: false });
    else set(boxSizeOfChoice(choice));
  };

  const onOpenChange = (open: boolean) => {
    if (!open) setShown({ ...shown, open: false });
  };

  return (
    <>
      <DropdownMenu open={shown.open && !shown.typing} onOpenChange={onOpenChange}>
        {/* The grip's box, within the window and below the title bar: a grip at the canvas's edge
          can be past them. */}
        <MenuPointTrigger at={at} size={request} />
        <DropdownMenuContent
          // Beside the grip, on its side of the element; flipped past it where there's no room.
          side={request.side}
          align="center"
          sideOffset={SIDE_OFFSET}
          collisionPadding={POPOVER_EDGE_ROOM}
          aria-label={label}
          aria-labelledby={undefined}
          onCloseAutoFocus={(event) => {
            // For the px field: the popover has the focus.
            if (shown.typing) event.preventDefault();
            else closed(event);
          }}
        >
          <DropdownMenuLabel>{t("canvas.gripPicker.size")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={boxChoiceOf(size)} onValueChange={choose}>
            <DropdownMenuRadioItem value={BOX_DEFAULT}>
              {t("editPanel.box.default")}
            </DropdownMenuRadioItem>
            {SPACING_TOKENS.map((token) => (
              <DropdownMenuRadioItem key={token} value={token}>
                {t(`field.spacing.${token}`)}
              </DropdownMenuRadioItem>
            ))}
            {px === undefined ? null : (
              <DropdownMenuRadioItem value={BOX_CUSTOM}>
                {boxPxName(px, advanced)}
              </DropdownMenuRadioItem>
            )}
          </DropdownMenuRadioGroup>
          {advanced ? (
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setShown({ ...shown, typing: true });
              }}
            >
              {t("canvas.gripPicker.typePx")}
            </DropdownMenuItem>
          ) : null}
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
                  {t(
                    vertical ? "canvas.gripPicker.topAndBottom" : "canvas.gripPicker.leftAndRight",
                  )}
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
      {advanced ? (
        <PointPopover
          at={at}
          size={request}
          open={shown.open && shown.typing}
          onOpenChange={onOpenChange}
          label={label}
          side={request.side}
          sideOffset={SIDE_OFFSET}
          onCloseAutoFocus={closed}
        >
          <p id={`${pxId}-sets`} className="m-0 mb-1 text-xs">
            {t("canvas.gripPicker.sets", { sides: sidesName })}
          </p>
          <BoxPxInput id={pxId} px={px} onSet={set} describedBy={`${pxId}-sets`} />
        </PointPopover>
      ) : null}
    </>
  );
}
