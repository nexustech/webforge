import {
  Button,
  EditPanel,
  type FieldRendererProps,
  type FieldRenderers,
  FieldRenderersProvider,
  toast,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n/components";
import { PaletteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { FontsApi } from "../../shared/ipc/fonts.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnThemes } from "../editor/own-themes.js";
import { useDocument } from "../editor/use-document.js";
import { themeFieldRenderers } from "../fields/index.js";
import { SavingFirstNote } from "../shell/SavingFirstNote.js";
import { OwnThemesUnread } from "./OwnThemesUnread.js";
import { useOwnThemeList } from "./own-themes-list.js";
import type { StudioState } from "./studio/studio-state.js";
import { colourPreview, ImageColours, OneOffColours, OwnColours } from "./ThemeColourTools.js";
import { type ThemeAsks, type ThemeSiteWide, themeName, withPaletteColor } from "./theme-edits.js";
import {
  applyThemeTabChange,
  OWN_COLOURS_FIELD,
  type ThemeTool,
  themeTabFields,
  themeTabSettingOf,
} from "./theme-tab-fields.js";
import type { ThemeTabState } from "./theme-tab-state.js";

/** What shows the Theme tab's colour `name` (`color.primary`) while it's dragged (5.30, OL-18). */
const previewOf = (session: EditorSession) => (name: string) => {
  const setting = themeTabSettingOf(name);
  if (setting?.kind !== "colour") return undefined;
  const { palette, role } = setting;
  return colourPreview(session, (tokens, color) => withPaletteColor(tokens, palette, role, color));
};

/** The tab's blocks (5.60), by field: Theme Studio's own, drawn only while their group is open. */
const BLOCKS: Readonly<Record<string, typeof OwnColours>> = {
  [OWN_COLOURS_FIELD]: OwnColours,
  imageColours: ImageColours,
  oneOffColours: OneOffColours,
} satisfies Readonly<Record<ThemeTool | typeof OWN_COLOURS_FIELD, unknown>>;

/** The renderer of the tab's blocks, whose changes ask through `asks`. */
function blockField(session: EditorSession, asks: ThemeAsks) {
  return function BlockField({ name }: FieldRendererProps<"block">) {
    const Tool = name === undefined ? undefined : BLOCKS[name];
    return Tool === undefined ? null : <Tool session={session} asks={asks} inTab />;
  };
}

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
   * Which groups are folded, and a field to reveal (CT-3), scrolled to and focused once drawn, then
   * cleared: the Edit panel's *Same as theme (Corners: Medium)* asks for its token's. The window's,
   * as the tab isn't drawn while another is shown.
   */
  readonly state: StoreApi<ThemeTabState>;
  /** The computer's fonts for the font picker: the preload API's (#668). */
  readonly fonts: () => FontsApi;
};

/**
 * The Theme tab (2.3a, F-DS-2): the site's theme as the Edit panel's rows. Its preset; its colours
 * by the glossary's names, each with what its contrast lacks; its fonts, as a pairing or one by one
 * in the font picker; its text; then each token the theme has, by group: every setting Theme Studio
 * has (TS-23). The same in Simple and
 * Advanced mode, codes and sizes in groups that start folded (TS-20). Another theme is
 * asked about first (D7); a colour or the fonts apply at once, with a toast that offers Undo
 * (LF-15); each change is one labelled step. The person's own themes are listed first; the first
 * change to a built-in one saves their own version of it, without asking (2.23, PH2-17, LF-15).
 */
export function ThemePanel({
  session,
  siteWide,
  studio,
  ownThemes,
  state,
  fonts,
}: ThemePanelProps) {
  const theme = useDocument(session, (site) => site.theme);
  // A change cancelled at a question says so (#614).
  const [asks] = useState<ThemeAsks>(() => ({
    siteWide,
    names: ownThemes,
    notify: (message) => toast(message),
  }));
  const [renderers] = useState<FieldRenderers>(() => ({
    ...themeFieldRenderers(fonts, previewOf(session)),
    block: blockField(session, asks),
  }));
  const root = useRef<HTMLDivElement>(null);
  const field = useStore(state, (now) => now.field);
  const closed = useStore(state, (now) => now.closed);
  useEffect(() => {
    if (field === undefined) return;
    const row = root.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(field)}"]`);
    row?.scrollIntoView({ block: "center" });
    row?.querySelector<HTMLElement>("input, select, button, [tabindex]")?.focus();
    state.setState({ field: undefined });
  }, [field, state]);
  const own = useOwnThemeList(ownThemes, theme);
  useEffect(() => {
    void ownThemes.refresh();
  }, [ownThemes]);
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
        <OwnThemesUnread ownThemes={ownThemes} className="px-3 pt-2" />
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
            fields={themeTabFields(theme, own)}
            closedGroups={closed}
            onClosedGroupsChange={(next) => state.setState({ closed: next })}
            onChange={onChange}
            // Each change is its own step as it's made: nothing waits for the field to be left.
            onCommit={() => undefined}
          />
        </div>
      </div>
    </FieldRenderersProvider>
  );
}
