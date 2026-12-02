import { cn, ScrollArea, Swatch } from "@webforge/editor-ui";
import type { ThemeTokens } from "@webforge/model";
import { oklchCss, THEME_PRESETS } from "@webforge/themes";
import { presetLabel } from "./template-labels.js";

/** The colours a theme's swatch row shows: its page, then its brand colours. */
const SWATCHES = ["base-100", "primary", "secondary", "accent"] as const;

/**
 * A theme's colours as a row of overlapping circles, the `roles` given in order: a theme in this
 * list, or a choice of colours in the quick start (#1822).
 */
export function ThemeSwatches({
  colors,
  roles,
}: {
  readonly colors: ThemeTokens["colors"];
  readonly roles: readonly (keyof ThemeTokens["colors"])[];
}) {
  return (
    <span className="flex shrink-0" aria-hidden>
      {roles.map((role) => (
        <Swatch
          key={role}
          colour={oklchCss(colors[role])}
          shape="round"
          className="-ml-1 size-4 first:ml-0"
        />
      ))}
    </span>
  );
}

/** A theme preset to choose: its name and a row of its main colours. */
function ThemeOption({
  preset,
  name,
  checked,
  onChoose,
}: {
  readonly preset: ThemeTokens;
  readonly name: string;
  readonly checked: boolean;
  readonly onChoose: () => void;
}) {
  const { colors } = preset;
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-sm border border-transparent px-2 py-1.5 text-sm",
        "hover:bg-hover has-[:checked]:border-selected-edge has-[:checked]:bg-accent has-[:checked]:text-accent-foreground",
        "has-[:focus-visible]:focus-ring",
      )}
    >
      <input
        type="radio"
        name={name}
        value={preset.preset}
        checked={checked}
        onChange={onChoose}
        className="sr-only"
      />
      <ThemeSwatches colors={colors} roles={SWATCHES} />
      <span className="truncate">{presetLabel(preset.preset)}</span>
    </label>
  );
}

/**
 * The theme presets to choose from, as New Site and Start a Site's step 2 list them, in a list
 * that scrolls: its scrollbar shown whenever there's more, not only on hover, with room beside it
 * so it doesn't cover the themes' edges (#1448).
 */
export function ThemeList({
  name,
  value,
  onChoose,
}: {
  /** The radio group's name. */
  readonly name: string;
  readonly value: string;
  readonly onChoose: (preset: ThemeTokens["preset"]) => void;
}) {
  return (
    <ScrollArea type="auto" className="min-h-0 flex-1">
      <div className="flex flex-col gap-1 p-px pr-3">
        {THEME_PRESETS.map((preset) => (
          <ThemeOption
            key={preset.preset}
            preset={preset}
            name={name}
            checked={value === preset.preset}
            onChoose={() => onChoose(preset.preset)}
          />
        ))}
      </div>
    </ScrollArea>
  );
}
