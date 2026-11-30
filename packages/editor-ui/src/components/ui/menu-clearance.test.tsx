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
  it("raises the top to the clearance, with no padding of the menu's own", () => {
    const { result } = renderHook(() => useMenuCollision(undefined), { wrapper: within(40) });
    expect(result.current).toEqual({ top: 40 });
  });

  it("keeps a number's padding on every side, its top raised to the clearance", () => {
    const { result } = renderHook(() => useMenuCollision(8), { wrapper: within(40) });
    expect(result.current).toEqual({ top: 40, right: 8, bottom: 8, left: 8 });
  });

  it("keeps an object's sides, its top raised to the clearance", () => {
    const { result } = renderHook(() => useMenuCollision({ left: 4, bottom: 12 }), {
      wrapper: within(40),
    });
    expect(result.current).toEqual({ left: 4, bottom: 12, top: 40 });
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
