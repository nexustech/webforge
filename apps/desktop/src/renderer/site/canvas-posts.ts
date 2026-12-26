import type { CanvasEngine } from "@webforge/engine";
import type { EditorSession } from "../editor/editor-session.js";
import { sitePostsOf } from "../editor/site-posts.js";

type Unsubscribe = () => void;

/**
 * Shows the site's posts in Latest posts sections on the canvas (6.10b), and draws them again only
 * when what the sections list changes ({@link sitePostsOf}). Not a document change, so no undo step.
 */
export function connectCanvasPosts(
  engine: Pick<CanvasEngine, "setPosts">,
  session: Pick<EditorSession, "history">,
): Unsubscribe {
  const postsNow = sitePostsOf(session);
  let shown = postsNow();
  // Said once to begin with, also when there's no Blog.
  engine.setPosts(shown);
  return session.history.document.subscribe(() => {
    const posts = postsNow();
    if (posts === shown) return;
    shown = posts;
    engine.setPosts(posts);
  });
}
