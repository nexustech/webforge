import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { SiteCssStatus } from "./site-css.js";

/**
 * Says that the canvas's styles are older than the site (#3162), once they've stopped being tried
 * for: a page drawn with them can look wrong, and only the canvas shows it. Said once until styles
 * arrive, which takes it away; *Try Again* asks for them at once. Returns how to stop.
 */
export function tellStylesOutdated({
  outdated,
  retry,
}: Pick<SiteCssStatus, "outdated" | "retry">): () => void {
  let notice: string | number | undefined;
  const clear = () => {
    if (notice !== undefined) toast.dismiss(notice);
    notice = undefined;
  };
  const stop = outdated.subscribe((now) => {
    clear();
    if (!now) return;
    notice = toast.error(t("canvas.stylesOutdated.message"), {
      ...UNTIL_CLOSED,
      action: { label: t("canvas.stylesFailed.retry"), onClick: retry },
    });
  });
  return () => {
    stop();
    clear();
  };
}
