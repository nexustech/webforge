import { CANVAS_HINT_ATTRIBUTE, type CanvasEngine } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { siteTextFor } from "@webforge/i18n/site-text";
import { type BindableSetting, type SiteDoc, settingValues, siteLabelsOf } from "@webforge/model";
import type { RenderContext, SiteBindings } from "@webforge/site-components";
import type { ShownPost } from "../editor/shown-post.js";

type Unsubscribe = () => void;

/**
 * What an element bound to an empty Site Settings value shows on the canvas (1.17): a faint hint
 * saying where to fill it in. Styled inline, since the canvas's site CSS has only the site's own
 * classes; the export shows nothing there.
 */
function emptySettingHint(key: BindableSetting) {
  return hint(t(`site.binding.empty.${key}`));
}

/**
 * A faint hint on the canvas, saying what to fill in where: faint enough to tell from the site's
 * text, and still readable at WCAG AA on a theme's surfaces (2.15b). The canvas draws its text at
 * 11 px on screen or more, whatever the zoom, over its slot in the page (`CANVAS_HINT_ATTRIBUTE`,
 * #1789); elsewhere it shows as it is.
 */
export function hint(text: string) {
  return (
    <span {...{ [CANVAS_HINT_ATTRIBUTE]: text }} style={{ opacity: 0.75, fontStyle: "italic" }}>
      {text}
    </span>
  );
}

/**
 * What the canvas draws its elements with from Site Settings (1.17, 2.8, 2.9b, 6.12): their values,
 * and hints where one is empty. *Style this ‹kind›…* draws the person's item with them too (#1772).
 */
export function canvasSettingsContext(settings: SiteDoc["settings"]): SiteBindings {
  const values = settingValues(settings);
  return {
    setting: (key) => values[key],
    emptySetting: emptySettingHint,
    openingHours: settings.contact.openingHours,
    socialProfiles: settings.social.profiles,
    // The Header's logo (HF-1): resolved as any Media image the canvas shows.
    logo: settings.general.logo,
    // In its place on a dark colour (HH-2).
    logoOnDark: settings.general.logoOnDark,
    socialHint: () => hint(t("site.binding.socialHint")),
    language: settings.general.language,
    siteText: siteTextFor(settings.general.language, siteLabelsOf(settings)),
    ...(settings.forms.service === undefined ? {} : { formService: settings.forms.service }),
    formHint: (reason) => hint(t(`site.binding.formHint.${reason}`)),
    elementHint: (missing) =>
      hint(
        t(`site.binding.elementHint.${missing}`, { section: t("site.settings.section.contact") }),
      ),
  };
}

/**
 * What the canvas draws a Blog's design with from the post shown (6.10a, 6.17b): its fields, a hint
 * where one is empty, saying where to fill it in, and its address on the web. *Style this ‹kind›…*
 * draws the person's item with them too (#2904). Nothing on a page that isn't a post.
 */
export function shownPostContext(
  post: ShownPost | undefined,
): Pick<RenderContext, "item" | "emptyItem" | "pageAddress"> {
  if (post === undefined) return {};
  const { values, labels, address } = post;
  const own = <Value,>(from: Readonly<Record<string, Value>>, field: string) =>
    Object.hasOwn(from, field) ? from[field] : undefined;
  return {
    ...(address === undefined ? {} : { pageAddress: address }),
    item: (field) => own(values, field),
    emptyItem: (field) => hint(t("blog.empty", { field: own(labels, field) ?? field })),
  };
}

/**
 * Shows Site Settings values on the canvas in elements bound to them, and draws the page again
 * whenever Site Settings change, so a value typed once shows on every page at once.
 */
export function connectCanvasSettings(
  engine: Pick<CanvasEngine, "setSettings">,
  session: {
    readonly history: {
      readonly document: {
        getState(): SiteDoc;
        subscribe(listener: (site: SiteDoc) => void): Unsubscribe;
      };
    };
  },
): Unsubscribe {
  let shown = session.history.document.getState().settings;
  const show = () => engine.setSettings(canvasSettingsContext(shown));
  show();
  return session.history.document.subscribe((site) => {
    if (site.settings !== shown) {
      shown = site.settings;
      show();
    }
  });
}
