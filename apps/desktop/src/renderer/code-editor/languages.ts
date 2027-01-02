import { css, cssLanguage } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import type { CodeLanguage } from "@webforge/site-check";
import { cssMarks, cssSiteCompletion } from "./css-language.js";
import type { CodeChecks, CodeMark } from "./marks.js";
import type { SiteNames } from "./site-names.js";

/** How the editor reads one language. */
type Language = {
  /** Its highlighting, and its completion with the site's names. */
  readonly extension: (names: () => SiteNames) => Extension;
  /** What's wrong in it that only it can say, besides the files it loads; none left out. */
  readonly marks?: (code: string, tree: Tree, checks: CodeChecks) => readonly CodeMark[];
};

/** The site's names in CSS, a stylesheet's or a `<style>`'s in HTML. */
const siteNamesInCss = (names: () => SiteNames) =>
  cssLanguage.data.of({
    autocomplete: cssSiteCompletion(names, (context) => syntaxTree(context.state)),
  });

/** The languages the editor knows, each with what it does for it. */
export const LANGUAGES: Readonly<Record<CodeLanguage, Language>> = {
  css: { extension: (names) => [css(), siteNamesInCss(names)], marks: cssMarks },
  html: { extension: (names) => [html(), siteNamesInCss(names)] },
  javascript: { extension: () => javascript() },
};
