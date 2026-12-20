import { type RefCallback, useLayoutEffect, useState } from "react";

/** A scrolling element's measures, as the DOM gives them. */
type Scrolled = Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">;

/**
 * How far above its foot an element still counts as at it, in pixels (#2663): "a few", as at 125%
 * interface text a person who scrolled to the end can be left a fraction of a pixel or two short.
 */
const NEAR_FOOT = 4;

/** Whether `shown` is scrolled to its foot (within {@link NEAR_FOOT}). */
export function atFoot(shown: Scrolled): boolean {
  return shown.scrollHeight - shown.scrollTop - shown.clientHeight <= NEAR_FOOT;
}

/** Props for the element {@link useKeepFoot} keeps at its foot. */
type KeepFoot<T extends HTMLElement> = {
  readonly ref: RefCallback<T>;
  readonly onScroll: () => void;
};

/**
 * Keeps an element at its foot while the person is there (#2648, #2663): the conversation follows a
 * reply as it's written, a message added and an action's result, and keeps its last reply in view
 * as the message box under it grows. Scrolled up, it leaves the person's place alone; scrolled back
 * to the foot, it follows again.
 *
 * Where it was is read as React draws each change and as it's scrolled. A drawing that finds it
 * away from its foot, when it was there, puts it back before the browser paints, whatever moved it:
 * more to hold or less room. It sets its own `scrollTop`, never `scrollIntoView`, so nothing around
 * it scrolls. It follows what a drawing changes, not a `ResizeObserver`'s report, which comes once
 * per rendering update and so misses a height the conversation had between two of them (a scroll
 * and a paste in one task): in the Assistant panel, everything that adds to the conversation comes
 * from the panel's store. A change of height with no drawing (the window made smaller) leaves it a
 * little above its foot until the next drawing puts it back.
 *
 * Until it's first read, and while it isn't drawn (_Loading…_, a consent screen), it counts as at
 * its foot, so the panel drawn again with a conversation in it (its tab switched back to, the
 * site's window reopened) shows the conversation's end.
 *
 * Hidden but still drawn (its column collapsed, the drawer closed), it measures 0, and the browser
 * may forget where it was scrolled. So while it's hidden it's neither read nor moved, and as it's
 * shown again, which no drawing marks, a `ResizeObserver` puts it back: at its foot if it was there,
 * else where the person left it.
 *
 * A person's scroll (the wheel, a key, the scrollbar) is the browser's to apply, and it comes to
 * the page with its `scroll` event in one rendering update, so no drawing falls between the two.
 * Where it is now, not how it got there, is what's read: the browser also moves `scrollTop` itself,
 * to keep it in range or keep what's in view where it was, as the box under it shrinks after a send.
 */
export function useKeepFoot<T extends HTMLElement>(): KeepFoot<T> {
  const [kept] = useState(keeper<T>);
  useLayoutEffect(() => kept.keep());
  return { ref: kept.ref, onScroll: kept.read };
}

/** What {@link useKeepFoot} keeps between drawings, and what it does with it. */
function keeper<T extends HTMLElement>() {
  let shown: T | null = null;
  // Where it was when last read, drawn and shown; none until then, so it counts as at its foot.
  let last: { readonly atFoot: boolean; readonly top: number } | undefined;
  // Whether it was hidden when last looked at: drawn, but measuring 0.
  let hidden = false;
  const read = () => {
    if (shown === null || shown.clientHeight > 0) {
      last = shown === null ? undefined : { atFoot: atFoot(shown), top: shown.scrollTop };
    }
  };
  const keep = () => {
    if (shown !== null && shown.clientHeight === 0) {
      hidden = true;
      return;
    }
    if (shown !== null && last !== undefined && !last.atFoot) {
      // Shown again, it's where the person left it.
      if (hidden) shown.scrollTop = last.top;
    } else if (shown !== null && !atFoot(shown)) {
      shown.scrollTop = shown.scrollHeight;
    }
    hidden = false;
    read();
  };
  const ref = (element: T | null) => {
    if (element === null) return;
    shown = element;
    const observer = new ResizeObserver(keep);
    observer.observe(element);
    return () => {
      observer.disconnect();
      shown = null;
      last = undefined;
      hidden = false;
    };
  };
  return { ref, read, keep };
}
