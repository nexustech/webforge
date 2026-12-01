import { TriangleAlertIcon } from "lucide-react";
import { type CSSProperties, Fragment, useId } from "react";
import { cn } from "../../lib/cn.js";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group.js";

/** One colour a {@link SwatchField} offers. */
export type SwatchOption = {
  readonly value: string;
  /** Its name, already translated ("Brand"). */
  readonly label: string;
  /** The colour as CSS, as the site shows it now; none for a choice that has no colour of its own. */
  readonly colour?: string;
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
};

/**
 * Colours to choose from (UX-25), each as a swatch in the site's own colour with its name, one to a
 * row so the whole name shows (#1007: two to a row cut "Surface 2" to "Sur…"): one click is one
 * change. An option can start a group under a heading of its own (the person's own colours). A
 * name still too long for the panel shows in full as its tooltip. Below them, a warning about the
 * colour chosen, read out when it appears.
 */
export function SwatchField({ id, labelId, options, value, onChoose, warning }: SwatchFieldProps) {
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
              <span
                aria-hidden
                data-swatch
                // An edge on every swatch, at 3:1 against its row (UI rules §3, #1786): a colour close
                // to the list's own (Surface on a light list) is still a swatch. The raised edge, as
                // a row's fill is lighter than the panel in Dark, the chosen row's lighter still
                // (4.0:1 and 3.4:1 there; the same as `--control-edge` in Light).
                className={cn(
                  "size-4 shrink-0 rounded-full border border-control-edge-raised",
                  option.colour !== undefined && "bg-(--swatch)",
                )}
                style={
                  option.colour === undefined
                    ? undefined
                    : ({ "--swatch": option.colour } as CSSProperties)
                }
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
