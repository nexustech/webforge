import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { t } from "@webforge/i18n";

/** Something the canvas draws with that can be older than the site, and what asks for it again. */
export type CanvasOutdated = {
  /** `true` once newer has stopped being tried for, until it comes. */
  readonly outdated: ReadonlyStore<boolean>;
  readonly retry: () => void;
};

/**
 * Says that the canvas shows some of the site as it was before its last changes (#3162): its styles,
 * or what its own components drew. Only the canvas shows it. One notice for all `sources`, until
 * none is outdated; *Try Again* asks for each that is. Closed by the person, it comes back only for
 * a source it hadn't said. Returns how to stop.
 */
export function tellCanvasOutdated(...sources: readonly CanvasOutdated[]): () => void {
  let notice: string | number | undefined;
  /** The outdated sources a notice has said, whether it still shows or the person closed it. */
  const said = new Set<CanvasOutdated>();
  const clear = () => {
    if (notice !== undefined) toast.dismiss(notice);
    notice = undefined;
  };
  const retry = () => {
    // All first: each clears itself as it's asked, and may fail again at once.
    const old = sources.filter(({ outdated }) => outdated.getState());
    for (const source of old) source.retry();
  };
  const follow = () => {
    const old = sources.filter(({ outdated }) => outdated.getState());
    const isNew = old.some((source) => !said.has(source));
    said.clear();
    for (const source of old) said.add(source);
    if (old.length === 0) clear();
    if (notice !== undefined || !isNew) return;
    notice = toast.error(t("canvas.stylesOutdated.message"), {
      ...UNTIL_CLOSED,
      onDismiss: ({ id }) => {
        if (id === notice) notice = undefined;
      },
      action: { label: t("canvas.stylesFailed.retry"), onClick: retry },
    });
  };
  const stops = sources.map(({ outdated }) => outdated.subscribe(follow));
  return () => {
    for (const stop of stops) stop();
    clear();
  };
}
