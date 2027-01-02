import { css, cssLanguage } from "@codemirror/lang-css";
import { html, htmlLanguage } from "@codemirror/lang-html";
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import type { CodeLanguage } from "@webforge/site-check";
import { cssMarks, cssSiteCompletion } from "./css-language.js";
import { htmlSiteCompletion, scriptSiteCompletion, unclosedTags } from "./html-language.js";
import type { CodeChecks, CodeMark } from "./marks.js";
import type { SiteNames } from "./site-names.js";

/** How the editor reads one language. */
type Language = {
  /** Its highlighting, and its completion with the site's names. */
  readonly extension: (names: () => SiteNames) => Extension;
  /** What's wrong in it that only it can say, besides the files it loads; none left out. */
  readonly marks?: (code: string, tree: Tree, checks: CodeChecks) => readonly CodeMark[];
  /** Whether those on the line being written wait until the person has left it, or the box. */
  readonly marksWhenLeft?: boolean;
};

/** The site's names in CSS, a stylesheet's or a `<style>`'s in HTML. */
const siteNamesInCss = (names: () => SiteNames) =>
  cssLanguage.data.of({
    autocomplete: cssSiteCompletion(names, (context) => syntaxTree(context.state)),
  });

/** The site's names in a script, one of its own or a `<script>`'s in HTML. */
const siteNamesInScript = (names: () => SiteNames) =>
  javascriptLanguage.data.of({
    autocomplete: scriptSiteCompletion(names, (context) => syntaxTree(context.state)),
  });

/** The languages the editor knows, each with what it does for it. */
export const LANGUAGES: Readonly<Record<CodeLanguage, Language>> = {
  css: { extension: (names) => [css(), siteNamesInCss(names)], marks: cssMarks },
  html: {
    extension: (names) => [
      html(),
      htmlLanguage.data.of({
        autocomplete: htmlSiteCompletion(names, (context) => syntaxTree(context.state)),
      }),
      siteNamesInCss(names),
      siteNamesInScript(names),
    ],
    marks: unclosedTags,
    marksWhenLeft: true,
  },
  javascript: { extension: (names) => [javascript(), siteNamesInScript(names)] },
};
