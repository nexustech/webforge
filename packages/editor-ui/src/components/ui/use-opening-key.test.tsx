// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useOpeningKey } from "./use-opening-key.js";

afterEach(cleanup);

it("is new each time the dialog opens, and never as it closes (#2832)", () => {
  const { result, rerender } = renderHook(({ open }) => useOpeningKey(open), {
    initialProps: { open: true },
  });
  const first = result.current;
  rerender({ open: false });
  expect(result.current).toBe(first);
  rerender({ open: true });
  expect(result.current).not.toBe(first);
});

it("is new for another subject while it's open, not as one goes with the close", () => {
  const { result, rerender } = renderHook(
    ({ open, about }: { open: boolean; about: object | undefined }) => useOpeningKey(open, about),
    { initialProps: { open: true, about: { name: "one" } as object | undefined } },
  );
  const first = result.current;
  rerender({ open: true, about: { name: "two" } });
  const second = result.current;
  expect(second).not.toBe(first);
  rerender({ open: false, about: undefined });
  expect(result.current).toBe(second);
});
