import { ColourPicker, type FieldRendererProps, Input, useDraft } from "@webforge/editor-ui";
import { t } from "@webforge/i18n/components";
import { type Oklch, oklchSchema } from "@webforge/model";
import { hexOf, hexToOklch } from "@webforge/themes";
import { TriangleAlertIcon } from "lucide-react";
import { useId } from "react";
import { ShadeButton } from "../ShadeButton.js";

/**
 * What shows a theme colour while it's dragged in the picker (5.30, OL-18): `show` each colour,
 * then `end`, saying whether the last was chosen (a change made through `onChange`) or not.
 */
export type ThemeColorPreview = {
  readonly show: (color: Oklch) => void;
  readonly end: (chosen: boolean) => void;
};

/** Six hex digits, with or without the `#`: what the hex box takes. */
const HEX = /^#?([0-9a-f]{6})$/i;

/**
 * One of the theme's colours in the Theme tab (2.3a, F-DS-2): Webforge's colour picker (5.26) and
 * the colour's hex code, each changing it once the person is done (the picker closed, Enter, or the
 * box left), and under them what its contrast with the colours it's used with lacks, below WCAG AA,
 * with a shade that reads, one click away (#1174). The Theme tab's open rows leave the code out
 * (TS-20). With `preview`, the page shows each colour while it's dragged (5.30).
 */
export function ThemeColorField({
  id,
  labelId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
  preview,
}: FieldRendererProps<"themeColor"> & { readonly preview?: ThemeColorPreview | undefined }) {
  const hexId = useId();
  const hexLabelId = useId();
  const warningsId = useId();
  const parsed = oklchSchema.safeParse(value);
  const hex = parsed.success ? hexOf(parsed.data) : "#000000";
  /** Uses `next`, a hex code, if it's another colour: one change. */
  const choose = (next: string) => {
    if (next === hex) return;
    onChange(hexToOklch(next));
    onCommit();
  };
  // What's typed in the hex box, until it's used; another colour starts it afresh.
  const draft = useDraft(hex, (typed) => {
    const digits = HEX.exec(typed.trim())?.[1]?.toLowerCase();
    if (digits === undefined) return { refused: null };
    choose(`#${digits}`);
    return { holds: `#${digits}` };
  });
  /** Uses the code typed; one that isn't a code goes back to the colour's own, saying nothing. */
  const applyTyped = () => {
    draft.set();
    draft.drop();
  };

  const { warnings, code = true } = field;
  const suggestion = field.suggestion?.();
  const suggested = suggestion === undefined ? undefined : oklchSchema.safeParse(suggestion.value);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {/* Its colour is a change once it closes, not at every step of a drag, which only shows
            it (5.30); the stored colour shows again when a change is declined (D7). */}
        <ColourPicker
          id={id}
          value={hex}
          aria-labelledby={labelId}
          aria-describedby={warnings.length === 0 ? undefined : warningsId}
          disabled={disabled}
          onChoose={choose}
          onPreview={preview === undefined ? undefined : (next) => preview.show(hexToOklch(next))}
          onPreviewEnd={preview?.end}
        />
        {code ? (
          <>
            <span id={hexLabelId} className="sr-only">
              {t("colour.hexCode")}
            </span>
            <Input
              id={hexId}
              aria-labelledby={`${labelId} ${hexLabelId}`}
              // Room for a whole code, "#405f39": under the swatch where the column is too narrow.
              className="w-0 min-w-[calc(7ch+1.25rem)] flex-1 font-mono text-xs"
              value={draft.text}
              spellCheck={false}
              disabled={disabled}
              onChange={(event) => draft.type(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  // Used up here: the key would go on to press the button of what opens next (D7's
                  // question, focused on Cancel).
                  event.preventDefault();
                  applyTyped();
                }
                if (event.key === "Escape" && draft.typed) {
                  event.stopPropagation();
                  draft.drop();
                }
              }}
              onBlur={applyTyped}
            />
          </>
        ) : null}
      </div>
      <ul id={warningsId} aria-live="polite" className="m-0 flex list-none flex-col gap-0.5 p-0">
        {warnings.map((warning) => (
          <li key={warning} className="flex items-start gap-1 text-xs text-foreground">
            <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
            {warning}
          </li>
        ))}
      </ul>
      {/* Not offered while the field can't be changed: it would be a button with nothing to do. */}
      {suggestion === undefined || suggested?.success !== true || disabled ? null : (
        <ShadeButton
          hex={hexOf(suggested.data)}
          labelId={labelId}
          onClick={() => {
            // As it is: the colour whose contrast was checked, not one rebuilt from text.
            draft.drop();
            onChange(suggested.data);
            onCommit();
          }}
        >
          {suggestion.label}
        </ShadeButton>
      )}
    </div>
  );
}
