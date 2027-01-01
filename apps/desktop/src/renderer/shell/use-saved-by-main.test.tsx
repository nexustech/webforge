// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { toast } from "@webforge/editor-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSavedByMain } from "./use-saved-by-main.js";

const error = vi.spyOn(toast, "error").mockReturnValue("");
beforeEach(() => error.mockClear());
afterEach(cleanup);

function setUp() {
  const close = vi.fn();
  const hook = renderHook(({ open }: { open: boolean }) => useSavedByMain(open, close), {
    initialProps: { open: true },
  });
  const work = Promise.withResolvers<string | undefined>();
  const save = () => {
    const saved = hook.result.current.save(() => work.promise);
    return {
      answer: (message?: string) =>
        act(async () => {
          work.resolve(message);
          await saved;
        }),
    };
  };
  return { ...hook, close, save };
}

describe("useSavedByMain (#3162)", () => {
  it("closes the dialog once it's saved", async () => {
    const { close, save, result } = setUp();
    const saving = save();
    expect(close).not.toHaveBeenCalled();
    await saving.answer();
    expect(close).toHaveBeenCalledOnce();
    expect(result.current.refused).toBeUndefined();
  });

  it("keeps it open and says why it wasn't, until the next opening", async () => {
    const { close, save, result, rerender } = setUp();
    await save().answer("Not saved.");
    expect(close).not.toHaveBeenCalled();
    expect(result.current.refused?.message).toBe("Not saved.");
    expect(error).not.toHaveBeenCalled();

    rerender({ open: false });
    rerender({ open: true });
    expect(result.current.refused).toBeUndefined();
  });

  it("says a failure in a notice once the person has cancelled", async () => {
    const { save, rerender, close } = setUp();
    const saving = save();
    rerender({ open: false });
    await saving.answer("Not saved.");
    expect(error).toHaveBeenCalledExactlyOnceWith("Not saved.");
    expect(close).not.toHaveBeenCalled();
  });

  it.each([undefined, "Not saved."])(
    "leaves another opening alone when the last one's answer comes (%s)",
    async (message) => {
      const { save, rerender, close, result } = setUp();
      const saving = save();
      rerender({ open: false });
      rerender({ open: true });
      await saving.answer(message);
      expect(close).not.toHaveBeenCalled();
      expect(result.current.refused).toBeUndefined();
      expect(error).toHaveBeenCalledTimes(message === undefined ? 0 : 1);
    },
  );
});
