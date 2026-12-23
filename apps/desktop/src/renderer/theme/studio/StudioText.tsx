import { Check, cn, Message, Select } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { optionsOf } from "@webforge/i18n/components";
import { TEXT_SIZES, TEXT_STYLES, type TextStyle, type ThemeTokens } from "@webforge/model";
import {
  isTokenSetting,
  LEADINGS,
  oklchCss,
  type TokenSetting,
  tokenValue,
  WEIGHTS,
} from "@webforge/themes";
import { type CSSProperties, useId } from "react";
import { previewFamily, TEXT_PX } from "../../fields/index.js";
import { settingLabel, tokenOptions } from "../theme-controls.js";
import { STUDIO_SETTINGS } from "./studio-settings.js";

/** A text style's step, as the type scale keeps it. */
type TextStep = ThemeTokens["typeScale"][TextStyle];

/** The tokens shown with the text: links' underline. */
const TOKENS = STUDIO_SETTINGS.text.filter(isTokenSetting);

/** Each line height in CSS, as Tailwind's `leading-*` has them. */
const LEADING_CSS: Readonly<Record<TextStep["leading"], number>> = {
  tight: 1.25,
  normal: 1.5,
  relaxed: 1.625,
};

/** A select of `options` for one part of a text style, labelled by its row and its column. */
function StepSelect<V extends string | number>({
  labelledBy,
  value,
  options,
  onChange,
}: {
  readonly labelledBy: string;
  readonly value: V;
  readonly options: readonly { readonly value: V; readonly label: string }[];
  readonly onChange: (value: V) => void;
}) {
  return (
    <Select
      aria-labelledby={labelledBy}
      className="h-7 w-full text-xs"
      options={options.map((option) => ({ value: String(option.value), label: option.label }))}
      value={String(value)}
      onChange={(event) => {
        const chosen = options.find((option) => String(option.value) === event.currentTarget.value);
        if (chosen !== undefined) onChange(chosen.value);
      }}
    />
  );
}

/** A token shown with the text, by its name: links' underline. */
function TextTokenRow({
  setting,
  theme,
  onToken,
}: {
  readonly setting: TokenSetting;
  readonly theme: ThemeTokens;
  readonly onToken: (setting: TokenSetting, value: unknown) => void;
}) {
  const labelId = useId();
  const value = tokenValue(theme, setting);
  if (setting.kind === "toggle") {
    return (
      <Check
        label={settingLabel(setting)}
        checked={value === true}
        onChange={(checked) => onToken(setting, checked)}
      />
    );
  }
  return (
    <>
      <span id={labelId} className="font-medium">
        {settingLabel(setting)}
      </span>
      <div className="w-40">
        <StepSelect
          labelledBy={labelId}
          value={String(value)}
          options={tokenOptions(setting)}
          onChange={(chosen) => onToken(setting, chosen)}
        />
      </div>
    </>
  );
}

/**
 * Theme Studio's text (F-DS-7): each text style, Heading 1 to small text, shown in itself, with
 * its size, weight and line height; then links, their underline shown on a sample that underlines
 * them on hover too, as the site does. Each change is one step.
 */
export function StudioText({
  theme,
  onStep,
  onToken,
}: {
  readonly theme: ThemeTokens;
  readonly onStep: (style: TextStyle, change: Partial<TextStep>) => void;
  readonly onToken: (setting: TokenSetting, value: unknown) => void;
}) {
  const sizeId = useId();
  const weightId = useId();
  const leadingId = useId();
  const rowId = useId();
  const sizes = TEXT_SIZES.map((size) => ({
    value: size,
    label: t("theme.textSize.option", { px: TEXT_PX[size] }),
  }));
  const weights = optionsOf("theme.studio.weight.", WEIGHTS);
  const leadings = optionsOf("theme.studio.leading.", LEADINGS);
  const textColour = oklchCss(theme.colors["base-content"]);
  return (
    <div className="flex flex-col gap-4">
      <table className="w-full border-collapse text-xs">
        <caption className="sr-only">{t("theme.studio.section.text")}</caption>
        <thead>
          <tr>
            <td />
            <th id={sizeId} scope="col" className="w-24 pb-1 text-left font-medium">
              {t("theme.studio.size")}
            </th>
            <th id={weightId} scope="col" className="w-28 pb-1 pl-2 text-left font-medium">
              {t("theme.studio.weight")}
            </th>
            <th id={leadingId} scope="col" className="w-28 pb-1 pl-2 text-left font-medium">
              {t("theme.studio.leading")}
            </th>
          </tr>
        </thead>
        <tbody>
          {TEXT_STYLES.map((style) => {
            const step = theme.typeScale[style];
            const heading = style.startsWith("h");
            const nameId = `${rowId}-${style}`;
            return (
              <tr key={style} className="border-t border-border">
                <th
                  id={nameId}
                  scope="row"
                  className="max-w-0 truncate py-1.5 pr-3 text-left font-normal"
                  style={{
                    fontFamily: previewFamily(heading ? theme.fonts.heading : theme.fonts.body),
                    // Shown at its size, up to a large heading's, so the row stays in the dialog.
                    fontSize: `${Math.min(TEXT_PX[step.size], 36)}px`,
                    fontWeight: step.weight,
                    lineHeight: LEADING_CSS[step.leading],
                  }}
                >
                  {t(`theme.textStyle.${style}`)}
                </th>
                <td className="py-1.5">
                  <StepSelect
                    labelledBy={`${nameId} ${sizeId}`}
                    value={step.size}
                    options={sizes}
                    onChange={(size) => onStep(style, { size })}
                  />
                </td>
                <td className="py-1.5 pl-2">
                  <StepSelect
                    labelledBy={`${nameId} ${weightId}`}
                    value={step.weight}
                    options={weights}
                    onChange={(weight) => onStep(style, { weight })}
                  />
                </td>
                <td className="py-1.5 pl-2">
                  <StepSelect
                    labelledBy={`${nameId} ${leadingId}`}
                    value={step.leading}
                    options={leadings}
                    onChange={(leading) => onStep(style, { leading })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-xs">
        {TOKENS.map((setting) => (
          <TextTokenRow key={setting.id} setting={setting} theme={theme} onToken={onToken} />
        ))}
        <p
          className="m-0 rounded-sm bg-(--surface) px-2 py-1 text-(--text)"
          style={
            {
              "--surface": oklchCss(theme.colors["base-100"]),
              "--text": textColour,
              "--link": oklchCss(theme.colors.primary),
              fontFamily: previewFamily(theme.fonts.body),
            } as CSSProperties
          }
        >
          <Message
            k="theme.studio.sample"
            parts={{
              link: (
                <span
                  className={cn(
                    "text-(--link) hover:underline",
                    theme.links.underline === "always" && "underline",
                  )}
                >
                  {t("theme.studio.linkText")}
                </span>
              ),
            }}
          />
        </p>
      </div>
    </div>
  );
}
