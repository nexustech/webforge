import { toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { importNotices } from "./import-notices.js";

vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<object>()),
  toast: vi.fn(),
}));

const shown = vi.mocked(toast);

afterEach(() => {
  shown.mockClear();
});

describe("importNotices (#2964)", () => {
  it("draws the button, which opens Help at its topic's heading", () => {
    const open = vi.fn(async () => true);

    importNotices({ open })("Not added", {
      duration: 10_000,
      action: { label: "Show Me How", help: "media.heic" },
    });

    expect(shown).toHaveBeenCalledExactlyOnceWith("Not added", {
      duration: 10_000,
      action: { label: "Show Me How", onClick: expect.any(Function) },
    });
    expect(open).not.toHaveBeenCalled();
    const [[, options] = []] = shown.mock.calls;
    (options as unknown as { action: { onClick(): void } }).action.onClick();
    expect(open).toHaveBeenCalledExactlyOnceWith({ page: "media", anchor: "iphone-photos-heic" });
  });

  it("draws no button for a message without one", () => {
    const notify = importNotices({ open: vi.fn(async () => true) });

    notify("Added");
    notify("Not added", { duration: 10_000 });

    expect(shown.mock.calls).toEqual([
      ["Added", {}],
      ["Not added", { duration: 10_000 }],
    ]);
  });
});
