import type { CanvasEngine } from "@webforge/engine";
import { disposers } from "../editor/disposers.js";
import type { EditorSession } from "../editor/editor-session.js";
import { type ShownPost, shownPostOf } from "../editor/shown-post.js";
import { shownPostContext } from "../site-settings/index.js";

type Unsubscribe = () => void;

/**
 * Shows the fields of the post shown (6.10a, ADR 0025) in its Blog's design on the canvas: its
 * title, date and picture where the design's elements are bound to them, and a hint where one is
 * empty, saying where to fill it in; and its address on the web, which Share buttons share
 * (6.17b). On a page that isn't a post, a bound element shows its own text, as the export draws
 * it. Drawn again only when what it shows changes ({@link shownPostOf}). Not a document change, so
 * no undo step.
 */
export function connectCanvasItem(
  engine: Pick<CanvasEngine, "setItem">,
  session: Pick<EditorSession, "history" | "ui">,
): Unsubscribe {
  const postNow = shownPostOf(session);
  /** What the canvas shows: `null` before it was told anything, `undefined` for no post. */
  let shown: ShownPost | undefined | null = null;
  const show = () => {
    const post = postNow();
    if (post === shown) return;
    shown = post;
    engine.setItem(post === undefined ? {} : shownPostContext(post));
  };
  show();
  const stopDocument = session.history.document.subscribe(show);
  const stopUi = session.ui.subscribe(show);
  return disposers(stopUi, stopDocument).dispose;
}
