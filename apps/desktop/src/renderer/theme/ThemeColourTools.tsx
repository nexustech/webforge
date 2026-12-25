import { useEditorLevel } from "@webforge/editor-ui";
import type { Oklch, OneOffUse, ThemeTokens } from "@webforge/model";
import { hexToOklch, nearestColour, ownColorIssues } from "@webforge/themes";
import { useDeferredValue } from "react";
import type { EditorSession } from "../editor/editor-session.js";
import { elementPlaceName } from "../editor/element-place.js";
import { canShowElement, showElement } from "../editor/show-element.js";
import { endThemePreview, followThemeChange, previewTheme } from "../editor/theme-preview.js";
import { useComponents, useDocument } from "../editor/use-document.js";
import type { ThemeColorPreview } from "../fields/index.js";
import {
  addOneOffToOwnColors,
  addOwnColor,
  applyNearestOwnColor,
  colorFieldsOf,
  deleteOwnColor,
  oneOffsOf,
  ownColorUseCount,
  renameOwnColor,
  setOwnColor,
  withOwnColor,
} from "./own-colours.js";
import { StudioImagePalette } from "./studio/StudioImagePalette.js";
import { StudioOneOffColours } from "./studio/StudioOneOffColours.js";
import { StudioOwnColours } from "./studio/StudioOwnColours.js";
import { setBrandColours, type ThemeAsks } from "./theme-edits.js";

// The parts of the theme's colours that are more than a row, wired to the site (5.60, TS-23): the
// Theme tab, each in a group that starts folded, and Theme Studio's Colours draw the same ones.

/** What each is drawn with. */
type ToolProps = {
  readonly session: EditorSession;
  readonly asks: ThemeAsks;
  /**
   * In the Theme tab: the group's heading names it, and the tab scrolls, so a long list has no
   * scrolling of its own.
   */
  readonly inTab?: boolean;
};

/**
 * What shows a colour while it's dragged (5.30, OL-18): the theme as `change` makes it with that
 * colour, on the canvas and Theme Studio's sample page, until the picker closes.
 */
export const colourPreview = (
  session: EditorSession,
  change: (tokens: ThemeTokens, color: Oklch) => ThemeTokens,
): ThemeColorPreview => ({
  show: (color) => previewTheme(session, change(session.history.document.getState().theme, color)),
  end: (chosen) => endThemePreview(session, chosen),
});

/** Brand colours proposed from an image in Media (PG-2). */
export function ImageColours({ session, asks }: ToolProps) {
  const theme = useDocument(session, (site) => site.theme);
  const media = useDocument(session, (site) => site.media);
  return (
    <StudioImagePalette
      media={media}
      theme={theme}
      onUse={(proposal, image) => setBrandColours(session, asks, proposal, image.fileName)}
    />
  );
}

/** The person's own colours (TC-1b): added, renamed, changed and deleted. */
export function OwnColours({ session, asks, inTab = false }: ToolProps) {
  const theme = useDocument(session, (site) => site.theme);
  return (
    <StudioOwnColours
      colors={theme.ownColors ?? []}
      startColor={theme.colors.primary}
      issues={ownColorIssues(theme)}
      inTab={inTab}
      onAdd={(name, color) => void addOwnColor(session, asks, name, color)}
      onRename={(id, name) => void renameOwnColor(session, asks, id, name)}
      onSetColor={(id, color) =>
        void followThemeChange(session, setOwnColor(session, asks, id, color))
      }
      usesOf={(id) => ownColorUseCount(session, id, colorFieldsOf(session.library))}
      onDelete={(id, uses) =>
        void deleteOwnColor(session, asks, id, uses, colorFieldsOf(session.library))
      }
      preview={(id) => colourPreview(session, (tokens, color) => withOwnColor(tokens, id, color))}
    />
  );
}

/** Nothing to do first: the page is in view beside the Theme tab. */
const atOnce = (show: () => void) => show();

const keyOfUse = (use: OneOffUse) => `${use.on} ${use.nodeId} ${use.field}`;

/**
 * Colours outside the theme (TC-4): every one-off on the site, with where it's used. The whole site
 * is walked for them, so it's drawn only while it shows. `beforeShow` runs before a use is gone to
 * on the canvas, and then goes on to it: Theme Studio, which covers the page, closes first.
 */
export function OneOffColours({
  session,
  asks,
  inTab = false,
  beforeShow = atOnce,
}: ToolProps & { readonly beforeShow?: (show: () => void) => void }) {
  const advanced = useEditorLevel() === "advanced";
  // Beside the page in the Theme tab, so a change there is drawn before the site is walked for it.
  const site = useDeferredValue(useDocument(session, (now) => now));
  const library = useComponents(session);
  const isColorField = colorFieldsOf(library);
  const oneOffs = oneOffsOf(site, library);
  const own = site.theme.ownColors ?? [];
  return (
    <StudioOneOffColours
      colours={oneOffs.map(({ hex, uses }) => ({
        hex,
        uses: uses.map((use) => ({
          key: keyOfUse(use),
          where: elementPlaceName(site, library, use.on, use.nodeId),
          canShow: canShowElement(session, use.on, use.nodeId),
        })),
      }))}
      own={own}
      inTab={inTab}
      saving={asks.siteWide}
      nearest={(hex) => nearestColour(hexToOklch(hex), own)}
      onAdd={async (hex, name) =>
        (await addOneOffToOwnColors(session, asks, hex, name, isColorField)) !== undefined
      }
      onUseNearest={(hex) => void applyNearestOwnColor(session, asks, hex, isColorField, advanced)}
      onShow={(hex, key) => {
        const use = oneOffs
          .find((each) => each.hex === hex)
          ?.uses.find((each) => keyOfUse(each) === key);
        if (use !== undefined && canShowElement(session, use.on, use.nodeId)) {
          beforeShow(() => showElement(session, use.on, use.nodeId));
        }
      }}
    />
  );
}
