import { createElement, type ReactNode } from "react";
import { type EditorLevel, EditorLevelProvider } from "./components/edit/editor-level.js";

/**
 * What Simple mode never shows (UI rules §8.3, #1738): a contrast ratio ("4.4:1"), a hex code
 * ("#405f39"), a size in px, a file name ("about.html") or a protocol (FTP, SFTP).
 */
export const SIMPLE_MODE_CODES =
  /\d(?:\.\d+)?:1\b|#[0-9a-f]{6}\b|(?:\d|\b)px\b|\.html\b|\bS?FTP\b/i;

/** Each code in `texts` that Simple mode shouldn't show, with the text it's in: none passes. */
export function simpleModeCodes(texts: readonly string[]): string[] {
  return texts.filter((text) => SIMPLE_MODE_CODES.test(text));
}

/**
 * A wrapper for Testing Library's `render` that draws what it renders at the editor's `level`, as
 * the app gives it (#1738): Simple mode is the default, with no codes; Advanced shows them.
 *
 * @example render(<ThemeStudio … />, { wrapper: atLevel("advanced") })
 */
export function atLevel(level: EditorLevel) {
  return function AtLevel({ children }: { readonly children: ReactNode }) {
    return createElement(EditorLevelProvider, { level, children });
  };
}
