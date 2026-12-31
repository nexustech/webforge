// @vitest-environment happy-dom
import { toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workingNotice } from "./working-notice.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("workingNotice", () => {
  it("shows at once, and goes when the work is done", () => {
    const loading = vi.spyOn(toast, "loading").mockReturnValue("notice");
    const dismiss = vi.spyOn(toast, "dismiss");

    const done = workingNotice("Cleaning up…");
    expect(loading).toHaveBeenCalledExactlyOnceWith("Cleaning up…");
    done();
    expect(dismiss).toHaveBeenCalledExactlyOnceWith("notice");
  });

  it("with `after`, shows only once the work has gone on that long (#1745)", () => {
    vi.useFakeTimers();
    const loading = vi.spyOn(toast, "loading").mockReturnValue("notice");
    const dismiss = vi.spyOn(toast, "dismiss");

    const quick = workingNotice("Restoring “Spring”…", { after: 1000 });
    quick();
    vi.advanceTimersByTime(1000);
    expect(loading).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();

    const slow = workingNotice("Restoring “Spring”…", { after: 1000 });
    vi.advanceTimersByTime(1000);
    expect(loading).toHaveBeenCalledExactlyOnceWith("Restoring “Spring”…");
    slow();
    expect(dismiss).toHaveBeenCalledExactlyOnceWith("notice");
  });
});
