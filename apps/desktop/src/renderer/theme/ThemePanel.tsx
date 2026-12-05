import {
  Button,
  EditPanel,
  type EditPanelField,
  FieldRenderersProvider,
  type OptionGroup,
  toast,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n/components";
import {
  type ColorRole,
  fontRefSchema,
  type Oklch,
  oklchSchema,
  TEXT_SIZES,
  TEXT_STYLES,
  type ThemeTokens,
} from "@webforge/model";
import {
  type ContrastIssue,
  catalogueFont,
  contrastIssues,
  FONT_PAIRINGS,
  readableShade,
  THEME_PRESETS,
  themePreset,
} from "@webforge/themes";
import { PaletteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { FontsApi } from "../../shared/ipc/fonts.js";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnThemes } from "../editor/own-themes.js";
import { endThemePreview, followThemeChange, previewTheme } from "../editor/theme-preview.js";
import { useDocument } from "../editor/use-document.js";
import { shownRatio, TEXT_PX, themeFieldRenderers } from "../fields/index.js";
import { SavingFirstNote, savingFirstOf } from "../shell/SavingFirstNote.js";
import { useOwnThemeList } from "./own-themes-list.js";
import type { StudioState } from "./studio/studio-state.js";
import { TOKEN_CONTROLS, tokenKey, tokenValue } from "./theme-controls.js";
import {
  COLOR_WORDS,
  presetName,
  QUICK_COLORS,
  ROLE_NAMES,
  setColor,
  setFont,
  setPairing,
  setTextScale,
  setTextSize,
  setToken,
  switchPreset,
  TEXT_SCALES,
  type ThemeAsks,
  type ThemeSiteWide,
  textScaleOf,
  themeName,
  withPaletteColor,
} from "./theme-edits.js";
import { named } from "./theme-words.js";

/** The theme's fonts, by what each is for, as the Fonts group lists them (3.22 adds the accent). */
const FONT_ROLES = ["heading", "body", "accent"] as const;

/** The pairing value of fonts that are no pairing: the person's own choice. */
const OWN_PAIRING = "own";

/** Simple mode's text size value of sizes set one by one, in Theme Studio or Advanced mode. */
const OWN_SCALE = "own";

/**
 * What shows the Theme tab's colour `name` (`color.primary`) while it's dragged (5.30, OL-18): the
 * theme with it, on the canvas, until the picker closes.
 */
const colourPreview = (session: EditorSession) => (name: string) => {
  const role = QUICK_COLORS.find((each) => `color.${each}` === name);
  if (role === undefined) return undefined;
  return {
    show: (color: Oklch) =>
      previewTheme(
        session,
        withPaletteColor(session.history.document.getState().theme, "colors", role, color),
      ),
    end: (chosen: boolean) => endThemePreview(session, chosen),
  };
};

/** The Theme tab's option groups before the tokens': the theme, its colours, fonts, text sizes. */
const GROUPS = {
  preset: { id: "preset", label: t("theme.group.preset") },
  colors: { id: "colors", label: t("theme.group.colors") },
  fonts: { id: "fonts", label: t("theme.group.fonts") },
  textSizes: { id: "textSizes", label: t("theme.group.textSizes") },
} as const satisfies Record<string, OptionGroup>;

/**
 * What `role`'s contrast lacks in the page colours (below WCAG AA), from the theme's `issues`, as
 * its field says it: in Site Check's words (#1174), with the ratio in Advanced mode.
 * Reversed sections' colours are Theme Studio's to check and change (2.3b): the tab changes only
 * their brand colours' hue (#200), and many presets have a pair there below AA already (#312).
 */
function contrastWarnings(
  issues: readonly ContrastIssue[],
  role: ColorRole,
  advanced: boolean,
): string[] {
  return issues.flatMap((issue) => {
    if (issue.palette !== "colors") return [];
    if (issue.background !== role && issue.foreground !== role) return [];
    const pair = {
      foreground: t(ROLE_NAMES[issue.foreground]),
      background: t(ROLE_NAMES[issue.background]),
    };
    return [
      advanced
        ? t("theme.contrast.hardToReadRatio", {
            ...pair,
            ratio: shownRatio(issue.ratio),
            needed: issue.required,
          })
        : t("theme.contrast.hardToRead", pair),
    ];
  });
}

/** A shade of `role` that reads with every colour it's used with, where it doesn't (#1174). */
function suggestedShade(theme: ThemeTokens, role: ColorRole) {
  const shade = readableShade(theme, role);
  if (shade === undefined) return undefined;
  const darker = shade.l < theme.colors[role].l;
  return { value: shade, label: t(darker ? "theme.contrast.darker" : "theme.contrast.lighter") };
}

/** The pairing `theme`'s fonts are, if they are one. */
const pairingOf = (theme: ThemeTokens) =>
  FONT_PAIRINGS.find(
    (pairing) =>
      catalogueFont(pairing.heading)?.family === theme.fonts.heading.family &&
      catalogueFont(pairing.body)?.family === theme.fonts.body.family,
  );

/** The theme list's value of one of the person's own themes (2.23): `own:<id>`. */
const ownValue = (theme: Pick<OwnTheme, "own">) => `own:${theme.own.id}`;

/**
 * The Theme tab's fields for `theme`, in its groups. Its theme list has the person's own themes
 * first (`own`, 2.23), then the built-in ones. Simple mode shows no codes (LF-16): each colour
 * without its hex code, and one text size for the site, not a size for each style.
 */
function themeFields(
  theme: ThemeTokens,
  own: readonly OwnTheme[],
  advanced: boolean,
): EditPanelField[] {
  const field = (spec: EditPanelField) => spec;
  const pairing = pairingOf(theme);
  const issues = contrastIssues(theme);
  // A preset this app doesn't list (from a newer version's file) is still shown as the theme's.
  const listed =
    theme.own !== undefined || THEME_PRESETS.some((preset) => preset.preset === theme.preset);
  return [
    field({
      kind: "select",
      name: "preset",
      group: "content",
      optionGroup: GROUPS.preset,
      label: t("theme.preset.label"),
      options: [
        ...own.map((each) => ({ label: each.own.name, value: ownValue(each) })),
        ...(listed ? [] : [{ label: theme.preset, value: theme.preset }]),
        ...THEME_PRESETS.map((preset) => ({
          label: presetName(preset.preset),
          value: preset.preset,
        })),
      ],
      value: theme.own === undefined ? theme.preset : ownValue({ own: theme.own }),
    }),
    ...QUICK_COLORS.map((role) =>
      field({
        kind: "themeColor",
        name: `color.${role}`,
        group: "content",
        optionGroup: GROUPS.colors,
        label: t(COLOR_WORDS[role].name),
        warnings: contrastWarnings(issues, role, advanced),
        code: advanced,
        suggestion: suggestedShade(theme, role),
        value: theme.colors[role],
      }),
    ),
    field({
      kind: "select",
      name: "fonts.pairing",
      group: "content",
      optionGroup: GROUPS.fonts,
      label: t("theme.fonts.pairing"),
      options: [
        ...FONT_PAIRINGS.map((each) => ({
          label: named(`fonts.pairing.${each.id}`) ?? each.id,
          value: each.id,
        })),
        ...(pairing === undefined ? [{ label: t("theme.fonts.own"), value: OWN_PAIRING }] : []),
      ],
      value: pairing?.id ?? OWN_PAIRING,
    }),
    // The accent (3.22): what an element or a title set to Accent takes, nothing else.
    ...FONT_ROLES.map((which) =>
      field({
        kind: "font",
        name: `fonts.${which}`,
        group: "content",
        optionGroup: GROUPS.fonts,
        label: t(`theme.fonts.${which}`),
        ...(which === "accent" ? { help: t("theme.fonts.accentHelp") } : {}),
        value: theme.fonts[which],
      }),
    ),
    ...(advanced ? [] : [textScaleField(theme)]),
    ...(advanced ? TEXT_STYLES : []).map((style) =>
      field({
        kind: "select",
        name: `textSize.${style}`,
        group: "content",
        optionGroup: GROUPS.textSizes,
        label: t(`theme.textStyle.${style}`),
        options: TEXT_SIZES.map((size) => ({
          label: t("theme.textSize.option", { px: TEXT_PX[size] }),
          value: size,
        })),
        value: theme.typeScale[style].size,
      }),
    ),
    ...TOKEN_CONTROLS.map((control) => {
      const key = tokenKey(control);
      const common = {
        name: `token.${key}`,
        group: "content" as const,
        optionGroup: {
          id: control.group,
          label: named(`theme.group.${control.group}`) ?? control.group,
        },
        label: named(`theme.token.${key}`) ?? key,
        value: tokenValue(theme, control),
      };
      return control.values === "toggle"
        ? field({ kind: "toggle", ...common })
        : field({
            kind: "select",
            ...common,
            options: control.values.map((value) => ({
              label: named(`theme.token.${key}.${value}`) ?? value,
              value,
            })),
          });
    }),
  ];
}

/** Simple mode's one text size for the site (LF-16), "Your own" once sized style by style. */
function textScaleField(theme: ThemeTokens): EditPanelField {
  const scale = textScaleOf(theme);
  return {
    kind: "select",
    name: "textScale",
    group: "content",
    optionGroup: GROUPS.textSizes,
    label: t("theme.textScale"),
    options: [
      ...TEXT_SCALES.map((each) => ({ label: t(`theme.textScale.${each}`), value: each })),
      ...(scale === undefined ? [{ label: t("theme.textScale.own"), value: OWN_SCALE }] : []),
    ],
    value: scale ?? OWN_SCALE,
  };
}

/** Props of {@link ThemePanel}. */
export type ThemePanelProps = {
  readonly session: EditorSession;
  /** Asks before another theme replaces this one on every page (D7). */
  readonly siteWide?: ThemeSiteWide | undefined;
  /** Theme Studio's state (2.3b): the tab's button opens it; the window draws it. */
  readonly studio?: StoreApi<StudioState> | undefined;
  /**
   * My themes (2.23): listed first, and asked for a name before the first change to a built-in
   * theme, which is read-only. Without them, a built-in theme changes in place.
   */
  readonly ownThemes?: OwnThemes | undefined;
  /**
   * A field to reveal (CT-3): scrolled to and focused once drawn, then cleared. The Edit panel's
   * *Same as theme (Corners: Medium)* asks for its token's.
   */
  readonly reveal?: StoreApi<{ readonly field?: string | undefined }> | undefined;
  /** The computer's fonts for the font picker: the preload API's (#668). */
  readonly fonts?: (() => FontsApi) | undefined;
  /**
   * Advanced mode: each colour's hex code and contrast ratio, and a size for each text style. In
   * Simple mode, the default, the tab shows no codes (LF-16).
   */
  readonly advanced?: boolean | undefined;
};

/** No field to reveal: the tab drawn without a registration's requests. */
const NO_REVEAL = createStore<{ readonly field?: string | undefined }>()(() => ({}));

/**
 * The Theme tab (2.3a, F-DS-2): the site's theme as the Edit panel's rows. Its preset; its colours
 * by the glossary's names, each with what its contrast lacks; its fonts, as a pairing or one by one
 * in the font picker; its text sizes; then each token the theme has, by group. Another theme is
 * asked about first (D7); a colour or the fonts apply at once, with a toast that offers Undo
 * (LF-15); each change is one labelled step. The person's own themes are listed first; the first
 * change to a built-in one saves their own version of it, without asking (2.23, PH2-17, LF-15).
 */
export function ThemePanel({
  session,
  siteWide,
  studio,
  ownThemes,
  reveal,
  fonts,
  advanced = false,
}: ThemePanelProps) {
  const theme = useDocument(session, (site) => site.theme);
  const [renderers] = useState(() => themeFieldRenderers(fonts, colourPreview(session)));
  const root = useRef<HTMLDivElement>(null);
  const field = useStore(reveal ?? NO_REVEAL, (state) => state.field);
  useEffect(() => {
    if (field === undefined) return;
    // A style's size is Simple mode's one Text size there (LF-16): the Edit panel's "Theme's:
    // Heading 2" still lands on what sets it.
    const shown = !advanced && field.startsWith("textSize.") ? "textScale" : field;
    const row = root.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(shown)}"]`);
    row?.scrollIntoView({ block: "center" });
    row?.querySelector<HTMLElement>("input, select, button, [tabindex]")?.focus();
    reveal?.setState({ field: undefined });
  }, [field, reveal, advanced]);
  const own = useOwnThemeList(ownThemes, theme);
  useEffect(() => {
    void ownThemes?.refresh();
  }, [ownThemes]);
  // A change cancelled at a question says so (#614).
  const asks: ThemeAsks = { siteWide, names: ownThemes, notify: (message) => toast(message) };
  const onChange = (name: string, value: unknown) => {
    const [kind, rest = ""] = name.split(/\.(.*)/s);
    if (kind === "preset") {
      const chosen = own.find((each) => ownValue(each) === value) ?? themePreset(String(value));
      if (chosen !== undefined) void switchPreset(session, asks, chosen);
    } else if (kind === "color") {
      const role = QUICK_COLORS.find((each) => each === rest);
      const color = oklchSchema.safeParse(value);
      if (role !== undefined && color.success) {
        void followThemeChange(session, setColor(session, asks, role, color.data));
      }
    } else if (name === "fonts.pairing") {
      const pairing = FONT_PAIRINGS.find((each) => each.id === value);
      if (pairing !== undefined) void setPairing(session, asks, pairing);
    } else if (name === "fonts.heading" || name === "fonts.body" || name === "fonts.accent") {
      const font = fontRefSchema.safeParse(value);
      const which = FONT_ROLES.find((each) => each === rest);
      if (font.success && which !== undefined) void setFont(session, asks, which, font.data);
    } else if (name === "textScale") {
      const scale = TEXT_SCALES.find((each) => each === value);
      if (scale !== undefined) void setTextScale(session, asks, scale);
    } else if (kind === "textSize") {
      const style = TEXT_STYLES.find((each) => each === rest);
      const size = TEXT_SIZES.find((each) => each === value);
      if (style !== undefined && size !== undefined) void setTextSize(session, asks, style, size);
    } else if (kind === "token") {
      const control = TOKEN_CONTROLS.find((each) => tokenKey(each) === rest);
      const allowed =
        control?.values === "toggle"
          ? typeof value === "boolean"
          : control?.values.includes(String(value)) === true;
      if (control !== undefined && allowed) void setToken(session, asks, control, value);
    }
  };
  return (
    <FieldRenderersProvider renderers={renderers}>
      <div ref={root} className="flex h-full flex-col">
        {studio === undefined ? null : (
          <div className="px-3 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              aria-haspopup="dialog"
              onClick={() => studio.setState({ open: true })}
            >
              <PaletteIcon aria-hidden className="size-3.5" />
              {t("theme.studio.open")}
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1">
          <EditPanel
            heading={t("theme.heading", {
              name: themeName(theme),
            })}
            // A change waiting for a version to be saved first, after a second (#1949): in the
            // heading's row, so the fields don't move under the pointer.
            headingAside={
              <SavingFirstNote
                siteWide={savingFirstOf(siteWide)}
                className="shrink-0 flex-row text-xs"
              />
            }
            itemKey="theme"
            single
            fields={themeFields(theme, own, advanced)}
            onChange={onChange}
            // Each change is its own step as it's made: nothing waits for the field to be left.
            onCommit={() => undefined}
          />
        </div>
      </div>
    </FieldRenderersProvider>
  );
}
