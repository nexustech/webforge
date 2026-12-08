import { Check, Select, ToggleGroup, ToggleGroupItem } from "@webforge/editor-ui";
import type { ThemeTokens } from "@webforge/model";
import { radiusCss, shadowCss } from "@webforge/themes";
import { type CSSProperties, type ReactNode, useId } from "react";
import { type TokenControl, tokenHelp, tokenKey, tokenValue } from "../theme-controls.js";
import { named } from "../theme-words.js";

/** A sample of a scale's step: a corner size or a shadow, drawn as the site draws it. */
function sampleStyle(control: TokenControl, value: string): CSSProperties | undefined {
  if (control.group === "radius") {
    return { borderRadius: radiusCss(value as ThemeTokens["radius"]["box"]) };
  }
  if (control.group === "shadow") return { boxShadow: shadowCss(value as ThemeTokens["shadow"]) };
  return undefined;
}

/** One token's row: its name and its control, a scale of samples where its values draw one. */
export function TokenRow({
  control,
  theme,
  onChange,
}: {
  readonly control: TokenControl;
  readonly theme: ThemeTokens;
  readonly onChange: (control: TokenControl, value: unknown) => void;
}) {
  const labelId = useId();
  const helpId = useId();
  const key = tokenKey(control);
  const help = tokenHelp(control);
  const value = tokenValue(theme, control);
  const label = named(`theme.token.${key}`) ?? key;
  const valueLabel = (each: string) => named(`theme.token.${key}.${each}`) ?? each;
  let drawn: ReactNode;
  if (control.values === "toggle") {
    drawn = (
      <Check
        label={label}
        checked={value === true}
        onChange={(checked) => onChange(control, checked)}
      />
    );
  } else if (control.group === "radius" || control.group === "shadow") {
    drawn = (
      <ToggleGroup
        type="single"
        aria-labelledby={labelId}
        className="flex flex-wrap gap-1"
        value={String(value)}
        onValueChange={(next) => {
          if (next !== "") onChange(control, next);
        }}
      >
        {control.values.map((each) => (
          <ToggleGroupItem
            key={each}
            value={each}
            tooltip={valueLabel(each)}
            className="flex h-auto flex-col items-center gap-1 px-1.5 py-1 text-2xs"
          >
            <span
              aria-hidden
              className="block h-7 w-11 border border-border-strong bg-panel"
              style={sampleStyle(control, each)}
            />
            {valueLabel(each)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  } else {
    drawn = (
      <Select
        aria-labelledby={labelId}
        {...(help === undefined ? {} : { "aria-describedby": helpId })}
        className="h-7 w-44 text-xs"
        options={control.values.map((each) => ({ value: each, label: valueLabel(each) }))}
        value={String(value)}
        onChange={(event) => onChange(control, event.currentTarget.value)}
      />
    );
  }
  return (
    <div
      className={`grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-3 py-1 ${
        // With a help line under its control, the name stays level with the control.
        help === undefined ? "items-center" : "items-start"
      }`}
    >
      {/* A checkbox names itself, beside it. */}
      <span
        id={labelId}
        className={`text-xs text-muted-foreground ${help === undefined ? "" : "leading-7"}`}
      >
        {control.values === "toggle" ? null : label}
      </span>
      <div className="min-w-0">
        {drawn}
        {/* Its help line, as the Theme tab's (5.46). */}
        {help === undefined ? null : (
          <p id={helpId} className="mt-1 text-2xs text-muted-foreground">
            {help}
          </p>
        )}
      </div>
    </div>
  );
}
