import type { ItemPreviews } from "../editor/areas.js";
import type { StylePreviews } from "../theme/style/StyleDialog.js";

/**
 * Stand-ins for the drawings of an item on a device, which use the canvas's CSS compiler that
 * tests and Storybook don't have (#2011): a box as wide as its place, saying what it would draw and
 * the look it would draw it with, or the device when no look is given. For Theme Studio's preview
 * strip and *Style this ‹kind›…*.
 */
export const itemPreviewsForTest: ItemPreviews = (node, device, theme) => (
  <div
    className="flex w-full items-center justify-center rounded-sm border border-dashed border-border p-2 text-center text-xs [overflow-wrap:anywhere] text-muted-foreground"
    style={{ height: device === "desktop" ? 120 : 200 }}
  >
    {theme === undefined
      ? `${node.type} (${device})`
      : `${node.type}: ${JSON.stringify(theme.looks?.[node.type] ?? {})}`}
  </div>
);

/** {@link itemPreviewsForTest} for *Style this ‹kind›…*, which draws in the site's theme: no look. */
export const stylePreviewsForTest: StylePreviews = (node, device) =>
  itemPreviewsForTest(node, device);
