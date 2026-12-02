import { PlusIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../../lib/cn.js";

/** Props of {@link Swatch}. */
export type SwatchProps = {
  /** The colour as CSS; none for a choice that has no colour of its own ("Same as theme"). */
  readonly colour?: string | undefined;
  /**
   * What it shows without a colour: `none` for a choice of no colour ("Same as theme"), a line
   * through it; `choose` for the way to choose a colour not yet chosen ("Another colour…"), a plus.
   */
  readonly empty?: "none" | "choose" | undefined;
  /** A circle, or a square with the editor's small corners. */
  readonly shape?: "round" | "square";
  /** Its size and place, which differ from one use to the next. */
  readonly className?: string;
  /** Text drawn on the colour, such as an image palette's role name: read out, unlike the swatch. */
  readonly children?: ReactNode;
};

/**
 * A colour, as the editor shows one to choose or compare (#1822): every swatch in the editor is
 * this, so `e2e/visual/control-edges.ts` finds each one by its `data-swatch`.
 * - **Its edge:** the raised control edge, at 3:1 or more on every surface a swatch sits on: 3.13:1
 *   on a toolbar and 4.0:1 on a field's or button's fill in Dark, 3.68:1 or more in Light (#1786).
 *   So a colour close to what's around it, white Surface on a white list, is still a swatch.
 * - **No colour:** a dashed edge with a slash through it, so "Same as theme" can't be taken for
 *   white (UI rules §3: a choice looks like one, in both appearances). The way to choose a colour
 *   not chosen yet ("Another colour…") has a plus instead: it isn't a choice of none.
 * - **High contrast:** drawn as it is (`forced-color-adjust: none`). Windows' high-contrast mode
 *   would drop its fill and its slash, leaving every swatch an empty outline, while a swatch's
 *   colour is what it shows. Its edge and its slash use the editor's own colours there too.
 *
 * Hidden from screen readers unless it holds text: the name beside it, or on it, says the colour.
 */
export function Swatch({
  colour,
  empty = "none",
  shape = "square",
  className,
  children,
}: SwatchProps) {
  const none = colour === undefined && empty === "none";
  const choose = colour === undefined && empty === "choose";
  return (
    <span
      aria-hidden={children === undefined || children === null ? true : undefined}
      data-swatch
      className={cn(
        "shrink-0 border border-control-edge-raised forced-color-adjust-none",
        shape === "round" ? "rounded-full" : "rounded-sm",
        none && "swatch-none border-dashed",
        choose && "flex items-center justify-center",
        colour !== undefined && "bg-(--swatch)",
        className,
      )}
      style={colour === undefined ? undefined : ({ "--swatch": colour } as CSSProperties)}
    >
      {choose ? <PlusIcon aria-hidden className="size-3/4 text-muted-foreground" /> : null}
      {children}
    </span>
  );
}
