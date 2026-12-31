import { ErrorFallback, Loading } from "@webforge/editor-ui";
import type { CanvasEngine } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { reportFailure } from "../log.js";
import type { SiteCssStatus } from "./site-css.js";

/**
 * How long the canvas says it's opening before it says its styles failed (#1013, #2595). Opening a
 * site takes 3 s at most on a usual machine (architecture §10); this allows a busy one. The page is
 * never shown unstyled (UI rules §8.1): if the styles come later, from the canvas's own tries, the
 * cover goes then.
 */
export const CANVAS_COVER_TIMEOUT_MS = 15_000;

/**
 * Covers the canvas until it shows the site with its CSS and fonts (#1013): the page's markup is
 * drawn before its compiled styles arrive, and unstyled it looks broken. After the editor's one
 * delay (`LOADING_DELAY_MS`, #1745) it says the site is opening with `Loading`, whose status is
 * there from the start, so a screen reader hears it too; a site that draws sooner shows nothing
 * flashing past (#1167). A canvas started again is covered again. If the styles fail for good, after
 * every try (`status`), or haven't come in {@link CANVAS_COVER_TIMEOUT_MS}, it says so, with Try
 * Again (#2595), which says it's opening again until they come or fail again: nothing to press
 * twice.
 */
export function CanvasCover({
  engine,
  status,
}: {
  readonly engine: CanvasEngine | null;
  readonly status: SiteCssStatus;
}) {
  const failed = useStore(status.failed);
  // The engine whose canvas has shown the site styled.
  const [styled, setStyled] = useState<CanvasEngine | null>(null);
  // The engine whose styles haven't come in time since it started, or since Try Again.
  const [late, setLate] = useState<CanvasEngine | null>(null);
  useEffect(() => engine?.onStyled(() => setStyled(engine)), [engine]);
  // While it's opening: each time, Try Again included, waits the whole time again.
  const failing = failed || (engine !== null && late === engine);
  useEffect(() => {
    if (engine === null || styled === engine || failing) return;
    const timer = setTimeout(() => {
      // said: canvas.stylesFailed.message
      reportFailure("canvas.styles", new Error("The site's styles didn't arrive in time"));
      setLate(engine);
    }, CANVAS_COVER_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [engine, styled, failing]);

  if (engine !== null && styled === engine) return null;
  if (failing) {
    return (
      <div className="editor__canvas-cover absolute inset-0 z-20 bg-background">
        <ErrorFallback
          message={t("canvas.stylesFailed.message")}
          actionLabel={t("canvas.stylesFailed.retry")}
          onAction={() => {
            setLate(null);
            status.retry();
          }}
        />
      </div>
    );
  }
  return (
    // Over the canvas until the site's styles arrive (#1013): the editor's own background, so
    // nothing of the page shows unstyled, and words large enough to see at a glance (#1167). Its
    // styles here, not in the editor's CSS, so its story shows it as the editor does.
    <div className="editor__canvas-cover absolute inset-0 z-20 flex items-center justify-center bg-background">
      <Loading className="text-[15px]">{t("canvas.opening")}</Loading>
    </div>
  );
}
