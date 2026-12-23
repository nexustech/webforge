/**
 * Simple mode for tests and stories (#1738), as `@webforge/editor-ui/simple-mode`: what it never
 * shows, and a render or a story at either level. It loads no Vitest, so a story can take it.
 */
import { type ComponentType, createElement, type ReactElement, type ReactNode } from "react";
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

/** The attributes that name or describe an element to a person, as a screen reader says them. */
const SAID_ATTRIBUTES = ["aria-label", "aria-description", "title", "alt", "placeholder"] as const;

/**
 * {@link simpleModeCodes} over what `root` shows and says: each text node on its own, and each
 * name an attribute gives. Not `textContent`, which joins text nodes with no space between, so a
 * code that touches the next word ("#808080Use a darker shade") would slip past the `\b`s.
 */
export function simpleModeCodesIn(root: Element): string[] {
  const texts: string[] = [];
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  for (let node: Node | null = walker.currentNode; node !== null; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim() ?? "";
      if (text !== "") texts.push(text);
    } else if (node instanceof Element) {
      for (const name of SAID_ATTRIBUTES) {
        const value = node.getAttribute(name);
        if (value !== null && value.trim() !== "") texts.push(value);
      }
    }
  }
  return simpleModeCodes(texts);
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

/** A story's decorator that draws it in Advanced mode, as {@link atLevel} does a test's render. */
export function inAdvancedMode(Story: ComponentType): ReactElement {
  return createElement(EditorLevelProvider, {
    level: "advanced",
    // biome-ignore lint/correctness/noChildrenProp: EditorLevelProvider's props require children, so createElement's types take them only among the props, in this module with no JSX (as atLevel does).
    children: createElement(Story),
  });
}
