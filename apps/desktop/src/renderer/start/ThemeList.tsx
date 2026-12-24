import { cn, ScrollArea, Swatch } from "@webforge/editor-ui";
import type { ThemeTokens } from "@webforge/model";
import { oklchCss, THEME_PRESETS } from "@webforge/themes";
import { useEffect, useId, useRef } from "react";
import { ThemeWords, themeWordsLabels } from "../shell/ThemeWords.js";
import { presetAbout, presetName } from "../shell/theme-names.js";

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

/** A theme preset to choose: a row of its main colours, its name, and what it's like (#2109). */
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
  const id = useId();
  const about = presetAbout(preset.preset);
  return (
    <label
      data-theme-option={preset.preset}
      className={cn(
        "flex cursor-pointer rounded-sm border border-transparent px-2 py-1.5 text-sm",
        "hover:bg-hover has-[:checked]:border-selected-edge has-[:checked]:bg-accent has-[:checked]:text-accent-foreground",
        "has-[:focus-visible]:focus-ring",
      )}
    >
      <input
        type="radio"
        {...themeWordsLabels(id, about)}
        name={name}
        value={preset.preset}
        checked={checked}
        onChange={onChoose}
        className="sr-only"
      />
      <ThemeWords
        id={id}
        name={presetName(preset.preset)}
        about={about}
        lead={<ThemeSwatches colors={colors} roles={SWATCHES} />}
      />
    </label>
  );
}

/**
 * Scrolls `list`'s own scroll area just far enough to show `preset`'s row whole. Its `scrollTop`,
 * never `scrollIntoView`, which would scroll the dialog around it too.
 */
function showOption(list: HTMLElement | null, preset: string): void {
  const area = list?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
  const row = list?.querySelector<HTMLElement>(`[data-theme-option="${CSS.escape(preset)}"]`);
  if (area === null || area === undefined || row === null || row === undefined) return;
  // From the list's top, which is the scrolled content's: the list is the row's offset parent.
  const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
  if (top < area.scrollTop) area.scrollTop = top;
  else if (bottom > area.scrollTop + area.clientHeight) area.scrollTop = bottom - area.clientHeight;
}

/**
 * The theme presets to choose from, as New Site and Start a Site's step 2 list them, in a list
 * that scrolls: its scrollbar shown whenever there's more, not only on hover, with room beside it
 * so it doesn't cover the themes' edges (#1448). A theme chosen for the person, by a template or as
 * the dialog opens, is scrolled into view (#2109); their own choice never moves the list.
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
  const list = useRef<HTMLDivElement>(null);
  /** The theme the person chose here last, which they can already see. */
  const own = useRef<string>(undefined);
  useEffect(() => {
    if (own.current !== value) showOption(list.current, value);
    own.current = undefined;
  }, [value]);
  return (
    <ScrollArea type="auto" className="min-h-0 flex-1">
      <div ref={list} className="relative flex flex-col gap-1 p-px pr-3">
        {THEME_PRESETS.map((preset) => (
          <ThemeOption
            key={preset.preset}
            preset={preset}
            name={name}
            checked={value === preset.preset}
            onChoose={() => {
              own.current = preset.preset;
              onChoose(preset.preset);
            }}
          />
        ))}
      </div>
    </ScrollArea>
  );
}
