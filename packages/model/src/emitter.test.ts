import { describe, expect, it, vi } from "vitest";
import { emitter } from "./emitter.js";

describe("emitter (#1973)", () => {
  it("tells every listener, in the order they were added", () => {
    const heard: string[] = [];
    const events = emitter<number>();
    events.add((value) => heard.push(`first ${value}`));
    events.add((value) => heard.push(`second ${value}`));
    events.emit(1);
    expect(heard).toEqual(["first 1", "second 1"]);
  });

  it("stops telling a listener once it stops, and stopping twice does nothing", () => {
    const listener = vi.fn();
    const events = emitter();
    const stop = events.add(listener);
    events.emit();
    stop();
    stop();
    events.emit();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("tells a listener once however often it's added", () => {
    const listener = vi.fn();
    const events = emitter<string>();
    events.add(listener);
    events.add(listener);
    events.emit("x");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
