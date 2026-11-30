import { createContext, type ReactNode, useContext } from "react";

/** How far below the window's top every menu keeps: the title bar's height (#1536, #1713). */
const Clearance = createContext(0);

/**
 * Keeps every menu under it (the title bar's, a dropdown's, a right-click's, and their submenus)
 * `top` px below the window's top: a menu taller than the room scrolls, as its height is the room
 * left, rather than rising over the title bar, where the window is dragged and its controls sit
 * (#1536, #1713). The window sets it once, to its title bar's height.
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

/** The height every menu keeps below the window's top ({@link MenuClearance}), 0 outside one. */
export function useMenuClearance(): number {
  return useContext(Clearance);
}

/** Padding on each side, as Radix's `collisionPadding` takes it. */
type Sides = Partial<Record<"top" | "right" | "bottom" | "left", number>>;

/** `given` collision padding with its top raised to the {@link MenuClearance}. */
export function useMenuCollision(given: number | Sides | undefined): Sides {
  const top = useContext(Clearance);
  if (typeof given === "number") {
    return { top: Math.max(top, given), right: given, bottom: given, left: given };
  }
  return { ...given, top: Math.max(top, given?.top ?? 0) };
}
