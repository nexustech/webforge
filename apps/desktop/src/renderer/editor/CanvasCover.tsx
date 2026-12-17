import { ErrorFallback, Loading } from "@webforge/editor-ui";
import type { CanvasEngine } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { reportFailure } from "../log.js";
import type { SiteCssStatus } from "./site-css.js";

/**
 * The longest the canvas stays covered (#1013): a compile that fails, or never answers, still
 * shows the page, unstyled, rather than a cover that never goes. Opening a site takes 3 s at most on
 * a usual machine (architecture §10); this allows a busy one.
 */
export const CANVAS_COVER_TIMEOUT_MS = 15_000;

/**
 * Covers the canvas until it shows the site with its CSS and fonts (#1013): the page's markup is
 * drawn before its compiled styles arrive, and unstyled it looks broken. After the editor's one
 * delay (`LOADING_DELAY_MS`, #1745) it says the site is opening with `Loading`, whose status is
 * there from the start, so a screen reader hears it too; a site that draws sooner shows nothing
 * flashing past (#1167). A canvas started again is covered again. If the styles fail for good, after
 * every try (`status`, #2595), it covers the canvas again, saying so, with Try again: the page is
 * never left unstyled with nothing said (UI rules §8.1).
 */
export function CanvasCover({
  engine,
  status,
}: {
  readonly engine: CanvasEngine | null;
  readonly status: SiteCssStatus;
}) {
  const failed = useStore(status.failed);
  // The engine whose canvas has shown the site styled, or given up waiting for it.
  const [shown, setShown] = useState<CanvasEngine | null>(null);
  useEffect(() => {
    if (engine === null) return;
    const timer = setTimeout(() => {
      reportFailure("canvas.styles", new Error("The site's styles didn't arrive in time"));
      setShown(engine);
    }, CANVAS_COVER_TIMEOUT_MS);
    const stop = engine.onStyled(() => {
      clearTimeout(timer);
      setShown(engine);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [engine]);

  if (failed) {
    return (
      <div className="editor__canvas-cover absolute inset-0 z-20 bg-background">
        <ErrorFallback
          message={t("canvas.stylesFailed.message")}
          actionLabel={t("canvas.stylesFailed.retry")}
          onAction={status.retry}
        />
      </div>
    );
  }
  if (engine !== null && shown === engine) return null;
  return (
    // Over the canvas until the site's styles arrive (#1013): the editor's own background, so
    // nothing of the page shows unstyled, and words large enough to see at a glance (#1167). Its
    // styles here, not in the editor's CSS, so its story shows it as the editor does.
    <div className="editor__canvas-cover absolute inset-0 z-20 flex items-center justify-center bg-background">
      <Loading className="text-[15px]">{t("canvas.opening")}</Loading>
    </div>
  );
}
