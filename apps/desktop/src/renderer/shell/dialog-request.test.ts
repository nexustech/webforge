// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createDialogRequest } from "./dialog-request.js";

describe("a dialog's request (#2007)", () => {
  it("opens with what it's asked for, in place of what it had, and closes", () => {
    const renaming = createDialogRequest<string>();
    const changed = vi.fn();
    const stop = renaming.subscribe(changed);
    expect(renaming.current()).toBeNull();

    renaming.open("Heading");
    expect(renaming.current()).toEqual({ value: "Heading" });
    renaming.open("Button");
    expect(renaming.current()).toEqual({ value: "Button" });
    renaming.close();
    expect(renaming.current()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(3);

    stop();
    renaming.open("Image");
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("opens with nothing when there's nothing to open it with", () => {
    const about = createDialogRequest();
    about.open();
    expect(about.current()).toEqual({ value: undefined });
    about.close();
    expect(about.current()).toBeNull();
  });

  it("draws what's asked for again as it changes, through useOpen", () => {
    const naming = createDialogRequest<{ readonly suggested: string }>();
    const { result } = renderHook(() => naming.useOpen());
    expect(result.current).toBeNull();

    act(() => naming.open({ suggested: "Hero" }));
    expect(result.current).toEqual({ value: { suggested: "Hero" } });
    act(() => naming.close());
    expect(result.current).toBeNull();
  });
});
