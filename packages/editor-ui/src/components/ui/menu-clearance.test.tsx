// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { MenuClearance, useMenuClearance, useMenuCollision } from "./menu-clearance.js";

const within =
  (top: number) =>
  ({ children }: { readonly children: ReactNode }) => (
    <MenuClearance top={top}>{children}</MenuClearance>
  );

describe("useMenuCollision (#1536, #1713)", () => {
  it("raises the top to the clearance, with no padding of the menu's own, and keeps 1 px elsewhere (#2552)", () => {
    const { result } = renderHook(() => useMenuCollision(undefined), { wrapper: within(40) });
    expect(result.current).toEqual({ top: 40, right: 1, bottom: 1, left: 1 });
  });

  it("keeps a number's padding on every side, its top raised to the clearance", () => {
    const { result } = renderHook(() => useMenuCollision(8), { wrapper: within(40) });
    expect(result.current).toEqual({ top: 40, right: 8, bottom: 8, left: 8 });
  });

  it("keeps an object's sides, its top raised to the clearance, and the others at 1 px (#2552)", () => {
    const { result } = renderHook(() => useMenuCollision({ left: 4, bottom: 12 }), {
      wrapper: within(40),
    });
    expect(result.current).toEqual({ left: 4, bottom: 12, top: 40, right: 1 });
  });

  // Floating UI draws a menu at the nearest whole device pixel, up to half one past the edge
  // it was moved to meet (#2552): 1 px of room is a floor, never added to the room given.
  it("raises each side under 1 px to 1 px, a number's and an object's alike (#2552)", () => {
    expect(renderHook(() => useMenuCollision(0)).result.current).toEqual({
      top: 1,
      right: 1,
      bottom: 1,
      left: 1,
    });
    expect(
      renderHook(() => useMenuCollision({ top: 0, right: 0.5, bottom: 2 })).result.current,
    ).toEqual({ top: 1, right: 1, bottom: 2, left: 1 });
    expect(renderHook(() => useMenuCollision(undefined)).result.current).toEqual({
      top: 1,
      right: 1,
      bottom: 1,
      left: 1,
    });
  });

  it("keeps a top above the clearance, given as a number or an object", () => {
    expect(renderHook(() => useMenuCollision(60), { wrapper: within(40) }).result.current.top).toBe(
      60,
    );
    expect(
      renderHook(() => useMenuCollision({ top: 72 }), { wrapper: within(40) }).result.current.top,
    ).toBe(72);
  });

  it("is the menu's own padding outside a clearance", () => {
    const { result } = renderHook(() => useMenuCollision(8));
    expect(result.current).toEqual({ top: 8, right: 8, bottom: 8, left: 8 });
    expect(renderHook(() => useMenuClearance()).result.current).toBe(0);
  });
});
