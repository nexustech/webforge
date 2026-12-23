import { TriangleAlertIcon } from "lucide-react";
import { Fragment, useId } from "react";
import { Swatch } from "../ui/swatch.js";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group.js";

/** One colour a {@link SwatchField} offers. */
export type SwatchOption = {
  readonly value: string;
  /** Its name, already translated ("Brand"). */
  readonly label: string;
  /** The colour as CSS, as the site shows it now; none for a choice that has no colour of its own. */
  readonly colour?: string;
  /** Without a colour: a choice of none, or the way to choose one not chosen yet ({@link Swatch}). */
  readonly empty?: "none" | "choose";
  /** A heading above it that starts a group of options, such as the person's own colours. */
  readonly heading?: string;
};

/** Props of {@link SwatchField}. */
export type SwatchFieldProps = {
  readonly id: string;
  readonly labelId: string;
  readonly options: readonly SwatchOption[];
  readonly value: string | undefined;
  /** One choice, which is one change. */
  readonly onChoose: (value: string) => void;
  /** A problem with the colour chosen, such as too little contrast; already translated. */
  readonly warning?: string | undefined;
  /** Shown but not changeable, as its field is (the field's row says why). */
  readonly disabled?: boolean;
};

/**
 * Colours to choose from (UX-25), each as a swatch in the site's own colour with its name, one to a
 * row so the whole name shows (#1007: two to a row cut "Surface 2" to "Sur…"): one click is one
 * change. An option can start a group under a heading of its own (the person's own colours). A
 * name still too long for the panel shows in full as its tooltip. Below them, a warning about the
 * colour chosen, read out when it appears.
 */
export function SwatchField({
  id,
  labelId,
  options,
  value,
  onChoose,
  warning,
  disabled = false,
}: SwatchFieldProps) {
  const warningId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <ToggleGroup
        id={id}
        type="single"
        aria-labelledby={labelId}
        aria-describedby={warning === undefined ? undefined : warningId}
        className="grid w-full grid-cols-1 gap-0.5"
        value={value ?? ""}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== "") onChoose(next);
        }}
      >
        {options.map((option) => (
          <Fragment key={option.value}>
            {option.heading === undefined ? null : (
              <span className="px-1.5 pt-1.5 text-xs font-medium text-muted-foreground">
                {option.heading}
              </span>
            )}
            <ToggleGroupItem
              value={option.value}
              tooltip={option.label}
              tooltipWhenCut
              className="h-7 justify-start gap-1.5 px-1.5 text-xs"
            >
              {/* At 3:1 against its row, the chosen one's too (#1786); none marked as none. */}
              <Swatch
                colour={option.colour}
                empty={option.empty}
                shape="round"
                className="size-4"
              />
              <span className="truncate">{option.label}</span>
            </ToggleGroupItem>
          </Fragment>
        ))}
      </ToggleGroup>
      <p
        id={warningId}
        aria-live="polite"
        className="m-0 flex items-start gap-1 text-xs text-foreground empty:hidden"
      >
        {warning === undefined ? null : (
          <>
            <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
            {warning}
          </>
        )}
      </p>
    </div>
  );
}
