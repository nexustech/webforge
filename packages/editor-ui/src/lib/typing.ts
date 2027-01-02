import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

/**
 * Sets a field's text as Enter would, without leaving the field or closing anything, and says
 * whether that changed what the field holds. One the field refuses stays as it was typed.
 */
export type FinishField = () => boolean;

/** The fields holding something typed or chosen that isn't set yet, each by its newest way to. */
const unset = new Set<{ readonly current: FinishField | undefined }>();

/** Where text is being composed: Japanese, Chinese, or an accent made with two keys. */
let composing: Element | undefined;
let watching = false;

/** Hears, once for the window, where text is being composed: a field draws nothing of it. */
function watchComposing(): void {
  if (watching) return;
  watching = true;
  // Captured, so a field that keeps its keys to itself is still heard.
  document.addEventListener(
    "compositionstart",
    (event) => {
      composing = event.target instanceof Element ? event.target : undefined;
    },
    true,
  );
  document.addEventListener(
    "compositionend",
    () => {
      composing = undefined;
    },
    true,
  );
}

/** Whether text is being composed now: one whose field has gone, or lost the focus, has ended. */
const isComposing = () =>
  composing !== undefined && composing === composing.ownerDocument.activeElement;

/**
 * Counts a field among those {@link finishTyping} sets, for as long as `finish` is given: while it
 * holds something typed that only Enter, or leaving it, would set (#3261). A field of text uses
 * `useDraft`, which calls this.
 */
export function useUnsetField(finish: FinishField | undefined): void {
  const latest = useRef(finish);
  useLayoutEffect(() => {
    latest.current = finish;
  });
  useLayoutEffect(watchComposing, []);
  const counted = finish !== undefined;
  useLayoutEffect(() => {
    if (!counted) return undefined;
    unset.add(latest);
    return () => {
      unset.delete(latest);
    };
  }, [counted]);
}

/**
 * Sets every field holding something typed (#3261), before the site is saved for what can't go on
 * without it: the window closing, a publish, Ctrl+S. Nothing loses the focus or closes. Says whether
 * any of them changed what it holds.
 *
 * Text still being composed is left alone, as setting it would cut the word short, unless the
 * window is `leaving`: what its field shows is then kept.
 */
export function finishTyping({ leaving }: { readonly leaving: boolean }): boolean {
  if (!leaving && isComposing()) return false;
  let changed = false;
  for (const field of [...unset]) {
    // Drawn before the next is asked, so a field already set doesn't count again.
    flushSync(() => {
      if (field.current?.() === true) changed = true;
    });
  }
  return changed;
}
