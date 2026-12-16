// @vitest-environment happy-dom

import { act, cleanup, renderHook } from "@testing-library/react";
import { toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setFailureLog } from "../log.js";
import { type LoadKey, useLoaded } from "./use-loaded.js";

afterEach(() => {
  cleanup();
  setFailureLog(undefined);
  vi.restoreAllMocks();
});

/** `useLoaded` drawn with `key`, its loads answered by hand, one each time it's called. */
function loading(key: LoadKey | undefined) {
  const answers: PromiseWithResolvers<string>[] = [];
  const load = vi.fn(() => {
    const answer = Promise.withResolvers<string>();
    answers.push(answer);
    return answer.promise;
  });
  const hook = renderHook(
    ({ key: shown }: { readonly key: LoadKey | undefined }) =>
      useLoaded(shown, load, { context: "test.read", failed: "It couldn't be read." }),
    { initialProps: { key } },
  );
  /** Answers load `index` with `value`, and lets React draw it. */
  const answer = async (index: number, value: string) => {
    await act(async () => answers[index]?.resolve(value));
  };
  return { ...hook, load, answers, answer };
}

describe("useLoaded (#2009)", () => {
  it("is loading, then ready with the answer, and loads nothing again for the same key", async () => {
    const { result, rerender, load, answer } = loading(["a"]);
    expect(result.current).toEqual({ status: "loading" });
    await answer(0, "Read");
    expect(result.current).toEqual({ status: "ready", value: "Read" });

    // A new array with the same values is the same key.
    rerender({ key: ["a"] });
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ status: "ready", value: "Read" });
  });

  it("shows loading for a new key as it's drawn, never the last key's answer, and loads it", async () => {
    const { result, rerender, load, answer } = loading(["a"]);
    await answer(0, "A");
    rerender({ key: ["b"] });
    expect(result.current).toEqual({ status: "loading" });
    expect(load).toHaveBeenCalledTimes(2);
    await answer(1, "B");
    expect(result.current).toEqual({ status: "ready", value: "B" });
  });

  it("sets nothing from an answer for a key that has gone", async () => {
    const { result, rerender, answer } = loading(["a"]);
    rerender({ key: ["b"] });
    await answer(0, "A");
    expect(result.current).toEqual({ status: "loading" });
    await answer(1, "B");
    await answer(0, "A");
    expect(result.current).toEqual({ status: "ready", value: "B" });
  });

  it("is failed when the load rejects, logged by its context and said", async () => {
    const log = vi.fn(async () => null);
    setFailureLog(log);
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const { result, answers } = loading(["a"]);
    await act(async () => answers[0]?.reject(Object.assign(new Error("x"), { code: "EPERM" })));
    expect(result.current).toEqual({ status: "failed" });
    expect(log).toHaveBeenCalledWith("test.read", "Error EPERM");
    expect(said).toHaveBeenCalledWith("It couldn't be read.");
  });

  it("says nothing of a failure for a key that has gone, though it's logged (#2009)", async () => {
    const log = vi.fn(async () => null);
    setFailureLog(log);
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const { rerender, answers } = loading(["a"]);
    rerender({ key: ["b"] });
    await act(async () => answers[0]?.reject(new Error("x")));
    expect(said).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("test.read", "Error");
  });

  it("asks nothing while there's no key, keeps what it read, and loads afresh with a key again", async () => {
    const { result, rerender, load, answer } = loading(undefined);
    expect(result.current).toEqual({ status: "loading" });
    expect(load).not.toHaveBeenCalled();

    rerender({ key: ["a"] });
    await answer(0, "First");
    // A dialog closing keeps its content as it goes.
    rerender({ key: undefined });
    expect(result.current).toEqual({ status: "ready", value: "First" });
    expect(load).toHaveBeenCalledTimes(1);
    // The same key as before: dropped while there was none, so read again.
    rerender({ key: ["a"] });
    expect(result.current).toEqual({ status: "loading" });
    expect(load).toHaveBeenCalledTimes(2);
    await answer(1, "Second");
    expect(result.current).toEqual({ status: "ready", value: "Second" });
  });

  it("never draws the last opening's answer in the next, not for one render (#2009)", async () => {
    const drawn: unknown[] = [];
    const answers: PromiseWithResolvers<string>[] = [];
    const load = () => {
      const answer = Promise.withResolvers<string>();
      answers.push(answer);
      return answer.promise;
    };
    const { rerender } = renderHook(
      ({ key }: { readonly key: LoadKey | undefined }) => {
        const loaded = useLoaded(key, load, { context: "test.read" });
        drawn.push(loaded);
        return loaded;
      },
      { initialProps: { key: ["opening"] as LoadKey | undefined } },
    );
    await act(async () => answers[0]?.resolve("Last opening's"));
    rerender({ key: undefined });

    // Opened again, its read held.
    const from = drawn.length;
    rerender({ key: ["opening"] });
    await act(async () => undefined);
    expect(drawn.slice(from)).not.toContainEqual({ status: "ready", value: "Last opening's" });
    expect(drawn.at(-1)).toEqual({ status: "loading" });
  });

  it("sets nothing from an answer that comes once the key has gone", async () => {
    const { result, rerender, answer } = loading(["a"]);
    rerender({ key: undefined });
    await answer(0, "Late");
    expect(result.current).toEqual({ status: "loading" });
  });

  it("is ready, not failed, for a load that answers with nothing", async () => {
    const { result } = renderHook(() =>
      useLoaded(["a"], async () => undefined, { context: "test.read" }),
    );
    await act(async () => undefined);
    expect(result.current).toEqual({ status: "ready", value: undefined });
  });
});
