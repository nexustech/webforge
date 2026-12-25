import { t } from "@webforge/i18n";
import type { EditorMode } from "@webforge/model";
import type { ViewOptions } from "../canvas-engine.js";
import { keepElementsGroups } from "./element-roles.js";
import { keepElementsEnabled } from "./enabled-elements.js";
import { NO_VIEW_OPTIONS } from "./engine-support.js";
import { applyPageFootCss } from "./page-foot.js";
import {
  applyCustomCss,
  applySiteStyles,
  applyThemePreviewCss,
  applyUncompiledCss,
  type SiteStyles,
} from "./site-styles.js";
import { applyViewOptions } from "./view-options.js";

/** What the canvas's document says it is (#465): the site's name as its title, and its language. */
type CanvasDocumentInfo = { readonly title: string; readonly language?: string };

/**
 * The canvas iframe's document and what the editor shows in it: the site's CSS, the View menu's
 * options (F-ED-25), Content mode's enabled elements, its title and language, and the elements'
 * wrappers kept as groups (#465). Each is set any time, and applied to the document whenever there
 * is one.
 */
export type CanvasFrame = {
  /** The canvas iframe's document, once Puck has created it. */
  document(): Document | null;
  /** Puck created the canvas's document (or has none, without an iframe): shows the editor's state in it. */
  attach(document: Document | undefined): void;
  /** Stops what `attach` showed, as the document goes. */
  detach(): void;
  mode(): EditorMode;
  setMode(mode: EditorMode): void;
  setViewOptions(options: ViewOptions): void;
  setSiteStyles(styles: SiteStyles): void;
  /** The site's own `custom.css` (6.8), after the site's CSS. */
  setCustomCss(css: string): void;
  /** A theme being chosen (5.30), over the site's CSS and before `custom.css`; "" for none. */
  setThemePreviewCss(css: string): void;
  /** Rules the site's CSS has yet to be compiled with (#1944), right after it; "" for none. */
  setUncompiledCss(css: string): void;
  /** Where a page shorter than the window has its spare height (#2809); "" for nowhere. */
  setPageFootCss(css: string): void;
  setDocumentInfo(info: CanvasDocumentInfo): void;
  /** The canvas went away. */
  forget(): void;
};

/**
 * A new {@link CanvasFrame}, in Design mode, labelling elements in the View menu with `nameOf`.
 * `onStyled` is told when a document of the canvas first shows the site with its CSS and the fonts
 * it uses (#1013): the styles attached, a frame drawn with them, then its fonts loaded.
 */
export function createCanvasFrame(
  nameOf: (id: string) => string | undefined,
  onStyled: () => void = () => undefined,
): CanvasFrame {
  let frameDocument: Document | null = null;
  /** The documents shown with the site's CSS: each is told once. */
  const styled = new WeakSet<Document>();
  let mode: EditorMode = "design";
  let viewOptions: ViewOptions = NO_VIEW_OPTIONS;
  let siteStyles: SiteStyles | null = null;
  let customCss = "";
  let themePreviewCss = "";
  let uncompiledCss = "";
  let pageFootCss = "";
  /** Stops keeping the canvas's elements enabled; set in Content mode (see `keepElementsEnabled`). */
  let stopKeepingEnabled: (() => void) | null = null;
  let stopViewOptions: (() => void) | null = null;
  let stopGroups: (() => void) | null = null;
  let documentInfo: CanvasDocumentInfo | null = null;

  /**
   * Gives `document` the site's name as its title, and its language (#465), and names the frame it's
   * in for screen readers (5.5): a frame needs a name of its own (axe's frame-title).
   */
  const applyDocumentInfo = (document: Document, info: CanvasDocumentInfo) => {
    document.title = info.title;
    document.defaultView?.frameElement?.setAttribute(
      "title",
      t("canvas.frame", { site: info.title }),
    );
    if (info.language === undefined || info.language === "") {
      document.documentElement.removeAttribute("lang");
    } else {
      document.documentElement.lang = info.language;
    }
  };

  /** Tells `onStyled` once `document`, now with the site's CSS, has drawn it and loaded its fonts. */
  const tellStyled = (document: Document) => {
    if (styled.has(document)) return;
    styled.add(document);
    const told = () => {
      if (frameDocument === document) onStyled();
    };
    // A frame first: the fonts start loading once the styles apply, and `fonts.ready` resolves at
    // once while nothing is loading yet.
    const afterFrame = () => {
      const fonts = document.fonts as FontFaceSet | undefined;
      if (fonts === undefined) told();
      else void fonts.ready.then(told, told);
    };
    const view = document.defaultView;
    if (view === null) afterFrame();
    else view.requestAnimationFrame(afterFrame);
  };

  const followMode = () => {
    stopKeepingEnabled?.();
    stopKeepingEnabled =
      mode === "content" && frameDocument !== null ? keepElementsEnabled(frameDocument) : null;
  };
  const followViewOptions = () => {
    stopViewOptions?.();
    stopViewOptions =
      frameDocument === null ? null : applyViewOptions(frameDocument, viewOptions, nameOf);
  };

  return {
    document: () => frameDocument,
    attach(document) {
      frameDocument = document ?? null;
      if (document !== undefined && siteStyles !== null) {
        applySiteStyles(document, siteStyles);
        tellStyled(document);
      }
      if (document !== undefined && customCss !== "") applyCustomCss(document, customCss);
      if (document !== undefined && themePreviewCss !== "") {
        applyThemePreviewCss(document, themePreviewCss);
      }
      if (document !== undefined && uncompiledCss !== "") {
        applyUncompiledCss(document, uncompiledCss);
      }
      if (document !== undefined && pageFootCss !== "") applyPageFootCss(document, pageFootCss);
      if (document !== undefined && documentInfo !== null)
        applyDocumentInfo(document, documentInfo);
      stopGroups?.();
      stopGroups = document === undefined ? null : keepElementsGroups(document);
      followMode();
      followViewOptions();
    },
    detach() {
      stopGroups?.();
      stopGroups = null;
      stopKeepingEnabled?.();
      stopKeepingEnabled = null;
      stopViewOptions?.();
      stopViewOptions = null;
    },
    mode: () => mode,
    setMode(next) {
      mode = next;
      followMode();
    },
    setViewOptions(options) {
      viewOptions = options;
      followViewOptions();
    },
    setSiteStyles(styles) {
      siteStyles = styles;
      if (frameDocument !== null) {
        applySiteStyles(frameDocument, styles);
        tellStyled(frameDocument);
      }
    },
    setCustomCss(css) {
      customCss = css;
      if (frameDocument !== null) applyCustomCss(frameDocument, css);
    },
    setThemePreviewCss(css) {
      themePreviewCss = css;
      if (frameDocument !== null) applyThemePreviewCss(frameDocument, css);
    },
    setUncompiledCss(css) {
      uncompiledCss = css;
      if (frameDocument !== null) applyUncompiledCss(frameDocument, css);
    },
    setPageFootCss(css) {
      if (css === pageFootCss) return;
      pageFootCss = css;
      if (frameDocument !== null) applyPageFootCss(frameDocument, css);
    },
    setDocumentInfo(info) {
      documentInfo = info;
      if (frameDocument !== null) applyDocumentInfo(frameDocument, info);
    },
    forget() {
      frameDocument = null;
    },
  };
}
