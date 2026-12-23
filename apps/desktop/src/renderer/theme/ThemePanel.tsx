import { Button, EditPanel, FieldRenderersProvider, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n/components";
import type { Oklch } from "@webforge/model";
import { ESSENTIAL_COLOURS } from "@webforge/themes";
import { PaletteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { FontsApi } from "../../shared/ipc/fonts.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnThemes } from "../editor/own-themes.js";
import { endThemePreview, previewTheme } from "../editor/theme-preview.js";
import { useDocument } from "../editor/use-document.js";
import { themeFieldRenderers } from "../fields/index.js";
import { SavingFirstNote } from "../shell/SavingFirstNote.js";
import { useOwnThemeList } from "./own-themes-list.js";
import type { StudioState } from "./studio/studio-state.js";
import { type ThemeAsks, type ThemeSiteWide, themeName, withPaletteColor } from "./theme-edits.js";
import { applyThemeTabChange, themeTabFields } from "./theme-tab-fields.js";

/**
 * What shows the Theme tab's colour `name` (`color.primary`) while it's dragged (5.30, OL-18): the
 * theme with it, on the canvas, until the picker closes.
 */
const colourPreview = (session: EditorSession) => (name: string) => {
  const role = ESSENTIAL_COLOURS.find((each) => `color.${each}` === name);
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

/** Props of {@link ThemePanel}. */
export type ThemePanelProps = {
  readonly session: EditorSession;
  /** Asks before another theme replaces this one on every page (D7). */
  readonly siteWide: ThemeSiteWide;
  /** Theme Studio's state (2.3b): the tab's button opens it; the window draws it. */
  readonly studio: StoreApi<StudioState>;
  /**
   * My themes (2.23): listed first; the first change to a built-in theme, which is read-only, saves
   * the person's own under a name clear of theirs.
   */
  readonly ownThemes: OwnThemes;
  /**
   * A field to reveal (CT-3): scrolled to and focused once drawn, then cleared. The Edit panel's
   * *Same as theme (Corners: Medium)* asks for its token's.
   */
  readonly reveal: StoreApi<{ readonly field?: string | undefined }>;
  /** The computer's fonts for the font picker: the preload API's (#668). */
  readonly fonts: () => FontsApi;
  /**
   * Advanced mode: each colour's hex code and contrast ratio, and a size for each text style. In
   * Simple mode the tab shows no codes (LF-16).
   */
  readonly advanced: boolean;
};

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
  advanced,
}: ThemePanelProps) {
  const theme = useDocument(session, (site) => site.theme);
  const [renderers] = useState(() => themeFieldRenderers(fonts, colourPreview(session)));
  const root = useRef<HTMLDivElement>(null);
  const field = useStore(reveal, (state) => state.field);
  useEffect(() => {
    if (field === undefined) return;
    // A style's size is Simple mode's one Text size there (LF-16): the Edit panel's "Theme's:
    // Heading 2" still lands on what sets it.
    const shown = !advanced && field.startsWith("textSize.") ? "textScale" : field;
    const row = root.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(shown)}"]`);
    row?.scrollIntoView({ block: "center" });
    row?.querySelector<HTMLElement>("input, select, button, [tabindex]")?.focus();
    reveal.setState({ field: undefined });
  }, [field, reveal, advanced]);
  const own = useOwnThemeList(ownThemes, theme);
  useEffect(() => {
    void ownThemes.refresh();
  }, [ownThemes]);
  // A change cancelled at a question says so (#614).
  const asks: ThemeAsks = { siteWide, names: ownThemes, notify: (message) => toast(message) };
  const onChange = (name: string, value: unknown) =>
    applyThemeTabChange(name, value, { session, asks, own });
  return (
    <FieldRenderersProvider renderers={renderers}>
      <div ref={root} className="flex h-full flex-col">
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
        <div className="min-h-0 flex-1">
          <EditPanel
            heading={t("theme.heading", {
              name: themeName(theme),
            })}
            // A change waiting for a version to be saved first, after a second (#1949): in the
            // heading's row, so the fields don't move under the pointer.
            headingAside={
              <SavingFirstNote siteWide={siteWide} className="shrink-0 flex-row text-xs" />
            }
            // The theme, whatever it's called: a built-in theme's first change saves the person's own,
            // "Light (yours)", and the fields keep their place and the focus (#2434).
            kind="theme"
            itemKey="theme"
            single
            fields={themeTabFields(theme, own, advanced)}
            onChange={onChange}
            // Each change is its own step as it's made: nothing waits for the field to be left.
            onCommit={() => undefined}
          />
        </div>
      </div>
    </FieldRenderersProvider>
  );
}
