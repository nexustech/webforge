import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PICTURE_DELAY_MS, versionPictures } from "./version-pictures.js";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("versionPictures (#1561)", () => {
  it("asks for each picture once no version has been saved for a moment, oldest first", async () => {
    const draw = vi.fn(async (_id: string) => undefined);
    const pictures = versionPictures(draw);

    pictures.add("first");
    await vi.advanceTimersByTimeAsync(PICTURE_DELAY_MS - 1);
    // Another version before the moment is up: both wait for it from then.
    pictures.add("second");
    await vi.advanceTimersByTimeAsync(PICTURE_DELAY_MS - 1);
    expect(draw).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(draw.mock.calls).toEqual([["first"], ["second"]]);
  });

  it("asks for one picture at a time, each after the one before it is done", async () => {
    let finish: () => void = () => undefined;
    const draw = vi.fn(
      (_id: string) =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const pictures = versionPictures(draw);
    pictures.add("first");
    pictures.add("second");
    await vi.advanceTimersByTimeAsync(PICTURE_DELAY_MS);
    expect(draw.mock.calls).toEqual([["first"]]);

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(draw.mock.calls).toEqual([["first"], ["second"]]);
  });

  it("asks for the rest when one picture fails", async () => {
    const draw = vi.fn(async (id: string) => {
      if (id === "first") throw new Error("no picture");
    });
    const pictures = versionPictures(draw);
    pictures.add("first");
    pictures.add("second");
    await vi.advanceTimersByTimeAsync(PICTURE_DELAY_MS);
    expect(draw.mock.calls).toEqual([["first"], ["second"]]);
  });

  it("asks for none once stopped, waiting or not", async () => {
    const draw = vi.fn(async (_id: string) => undefined);
    const pictures = versionPictures(draw);
    pictures.add("first");
    pictures.stop();
    pictures.add("second");
    await vi.advanceTimersByTimeAsync(PICTURE_DELAY_MS * 2);
    expect(draw).not.toHaveBeenCalled();
  });
});
