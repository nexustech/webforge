import { createContext, type ReactNode, useContext } from "react";

/** How far below the window's top every menu and tooltip keeps: the title bar's height (#1536, #1713). */
const Clearance = createContext(0);

/**
 * Keeps every menu under it (the title bar's, a dropdown's, a right-click's, and their submenus)
 * `top` px below the window's top: a menu taller than the room scrolls, as its height is the room
 * left, rather than rising over the title bar, where the window is dragged and its controls sit
 * (#1536, #1713). Tooltips keep under it too (#3025). The window sets it once, to its title bar's
 * height.
 */
export function MenuClearance({
  top,
  children,
}: {
  readonly top: number;
  readonly children: ReactNode;
}) {
  return <Clearance value={top}>{children}</Clearance>;
}

/** The height every menu and tooltip keeps below the window's top ({@link MenuClearance}), 0 outside one. */
export function useMenuClearance(): number {
  return useContext(Clearance);
}

/**
 * The least room a menu keeps from each edge, in CSS px. Floating UI moves a menu that doesn't
 * fit until it meets the edge, then draws it at the nearest whole device pixel (`roundByDPR`),
 * which can put it up to half a device pixel past: 0.3 px at 125% text took the Edit menu past
 * the window's bottom (#2552). Half a device pixel is under 1 px at any zoom from 50% up.
 */
const EDGE_ROOM = 1;

/** Padding on each side, as Radix's `collisionPadding` takes it. */
type Sides = Partial<Record<"top" | "right" | "bottom" | "left", number>>;

/**
 * `given` collision padding with its top raised to the {@link MenuClearance}, and each side to
 * at least {@link EDGE_ROOM}: room a menu already keeps stays as it is.
 */
export function useMenuCollision(given: number | Sides | undefined): Sides {
  const clearance = useMenuClearance();
  const sides: Sides = typeof given === "number" ? side(given) : (given ?? {});
  return {
    top: Math.max(EDGE_ROOM, clearance, sides.top ?? 0),
    right: Math.max(EDGE_ROOM, sides.right ?? 0),
    bottom: Math.max(EDGE_ROOM, sides.bottom ?? 0),
    left: Math.max(EDGE_ROOM, sides.left ?? 0),
  };
}

/** One padding on every side. */
function side(padding: number): Sides {
  return { top: padding, right: padding, bottom: padding, left: padding };
}
