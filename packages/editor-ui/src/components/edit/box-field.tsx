import { boxPxName, t } from "@webforge/i18n";
import {
  BOX_CUSTOM,
  BOX_DEFAULT,
  BOX_SIDES,
  type BoxSide,
  type BoxSize,
  type BoxValue,
  boxChoiceOf,
  boxValueOf,
  boxWithSides,
  SPACING_TOKENS,
  sameJson,
} from "@webforge/model";
import { useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group.js";
import { BoxPxInput } from "./box-px-input.js";
import { useEditorLevel } from "./editor-level.js";
import type { FieldRendererProps } from "./field-spec.js";
import { describedBy } from "./text-field.js";
import { ToggleField } from "./toggle-field.js";

const isBoxSide = (side: string): side is BoxSide => BOX_SIDES.some((each) => each === side);

/** The size a toggle's choice sets: a token, or `undefined` for {@link BOX_DEFAULT}. */
const sizeOfChoice = (choice: string): BoxSize | undefined =>
  SPACING_TOKENS.find((token) => token === choice);

/**
 * Padding or margin per side (1.32): a size for each side, or one for every side at once. Each
 * choice is one change. Turning "Same on every side" on or off changes nothing by itself.
 *
 * In Advanced mode each also takes px (C4a, #1830). A side that holds px shows a pressed "Custom",
 * with its px in Advanced mode and none in Simple (UI rules §8.3); a size replaces it.
 */
export function BoxField({
  id,
  labelId,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"box">) {
  const advanced = useEditorLevel() === "advanced";
  const box = boxValueOf(value);
  const sides = field.sides.flatMap((side) =>
    isBoxSide(side.value) ? [{ ...side, side: side.value }] : [],
  );
  const sizesOf = (of: BoxValue) => sides.map(({ side }) => of[side]);
  const sizes = sizesOf(box);
  const allSame = sizes.every((size) => size === sizes[0]);
  const shownOf = (of: BoxValue) =>
    sizesOf(of)
      .map((size) => String(size ?? BOX_DEFAULT))
      .join(" ");
  const shown = shownOf(box);
  // The mode goes with the sizes it was chosen for, or the sizes this field last changed them to.
  // Other sizes (another element or device, Undo) start it afresh: every side at once if they are
  // all the same. Worked out while drawing, never stored then (R2).
  const [mode, setMode] = useState<{ readonly same: boolean; readonly shown: string }>({
    same: allSame,
    shown,
  });
  const same = mode.shown === shown ? mode.same : allSame;
  /** Reports `next`, keeping the mode for it. */
  const change = (next: BoxValue) => {
    setMode({ same, shown: shownOf(next) });
    onChange(next);
  };
  /** Sets `of` to `size`, as one change; none for the sizes they hold already. */
  const setSides = (of: readonly BoxSide[], size: BoxSize | undefined) => {
    const next = boxWithSides(box, of, size);
    if (sameJson(next, box)) return;
    change(next);
    onCommit();
  };

  /**
   * The sizes for `of`, `chosen` pressed (none for sides that differ), then "Custom" while they
   * hold `px`; in Advanced mode, the px field under them.
   */
  const choices = (
    choiceId: string,
    labelledBy: string,
    chosen: string,
    px: number | undefined,
    of: readonly BoxSide[],
  ) => (
    <>
      <ToggleGroup
        id={choiceId}
        type="single"
        aria-labelledby={labelledBy}
        aria-invalid={errorId !== undefined}
        aria-describedby={describedBy(errorId, helpId)}
        disabled={disabled}
        className="flex w-full flex-wrap"
        value={chosen}
        onValueChange={(next) => {
          // Custom is pressed already: it sets nothing.
          if (next !== "" && next !== BOX_CUSTOM) setSides(of, sizeOfChoice(next));
        }}
      >
        {[
          { label: t("editPanel.box.default"), value: BOX_DEFAULT },
          ...field.options,
          ...(px === undefined ? [] : [{ label: boxPxName(px, advanced), value: BOX_CUSTOM }]),
        ].map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            // Never narrower than its label: in a narrow column (LF-7) the options wrap instead.
            className="min-w-fit flex-1"
          >
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {advanced && !disabled ? (
        <BoxPxInput
          id={`${choiceId}-px`}
          labelledBy={labelledBy}
          px={px}
          setOnBlur
          onSet={(next) => setSides(of, next)}
        />
      ) : null}
    </>
  );

  const sameId = `${id}-same`;
  const pxOf = (size: BoxSize | undefined) => (typeof size === "number" ? size : undefined);
  const first = sizes[0];
  return (
    <div id={id} className="flex flex-col gap-2">
      {sides.length > 1 ? (
        <div className="flex items-center gap-2">
          <ToggleField
            id={sameId}
            labelId={`${labelId} ${sameId}-label`}
            field={{ kind: "toggle", label: t("editPanel.box.same") }}
            value={same}
            disabled={disabled}
            onChange={(next) => setMode({ same: next === true, shown })}
            onCommit={() => undefined}
          />
          <label id={`${sameId}-label`} htmlFor={sameId} className="text-xs text-muted-foreground">
            {t("editPanel.box.same")}
          </label>
        </div>
      ) : null}
      {same || sides.length === 1
        ? choices(
            `${id}-all`,
            labelId,
            allSame ? boxChoiceOf(first) : "",
            allSame ? pxOf(first) : undefined,
            sides.map(({ side }) => side),
          )
        : sides.map(({ side, label }, index) => {
            const sideId = `${id}-${side}`;
            const size = sizes[index];
            return (
              <div key={side} className="flex flex-col gap-1">
                <span id={`${sideId}-label`} className="text-2xs text-muted-foreground">
                  {label}
                </span>
                {choices(sideId, `${labelId} ${sideId}-label`, boxChoiceOf(size), pxOf(size), [
                  side,
                ])}
              </div>
            );
          })}
    </div>
  );
}
