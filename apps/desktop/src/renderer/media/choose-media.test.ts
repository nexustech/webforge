import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClipboardApi, ClipboardReadResult } from "../../shared/ipc/clipboard.js";
import type { MediaProgress } from "../../shared/ipc/media.js";
import { setFailureLog } from "../log.js";
import { PHOTO } from "../testing/fixtures.js";
import { readWithNotice } from "./choose-media.js";

/** A clipboard main is still reading, and main's side of its import. */
function pasting() {
  let listener: (operationId: string, progress: MediaProgress) => void = () => undefined;
  let answer: (result: ClipboardReadResult) => void = () => undefined;
  const clipboard = {
    read: vi.fn<ClipboardApi["read"]>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    ),
  };
  const stopListening = vi.fn();
  const media = {
    cancelImport: vi.fn(async () => null),
    onImportProgress: (listen: typeof listener) => {
      listener = listen;
      return stopListening;
    },
  };
  const read = readWithNotice(clipboard, media)();
  const operationId = clipboard.read.mock.calls[0]?.[1] ?? "";
  return {
    read,
    media,
    operationId,
    stopListening,
    tell: (progress: MediaProgress) => listener(operationId, progress),
    finish: (result: ClipboardReadResult) => answer(result),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (done: () => void) => setTimeout(done, 16));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("readWithNotice (#2861)", () => {
  it("shows nothing for a paste that adds no files, however long it takes", async () => {
    const loading = vi.spyOn(toast, "loading");
    const paste = pasting();
    await vi.advanceTimersByTimeAsync(5 * LOADING_DELAY_MS);
    paste.finish({ status: "empty" });
    expect(await paste.read).toEqual({ status: "empty" });
    expect(loading).not.toHaveBeenCalled();
    expect(paste.stopListening).toHaveBeenCalledOnce();
  });

  it("says it's adding to Media after a second, and its Cancel keeps what came in", async () => {
    const loading = vi.spyOn(toast, "loading");
    const paste = pasting();
    paste.tell({ done: 0, total: 2 });
    await vi.advanceTimersByTimeAsync(LOADING_DELAY_MS - 100);
    expect(loading).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    const [title, shown] = loading.mock.calls[0] ?? [];
    expect(title).toBe("Adding to Media…");
    const { action } = shown as unknown as {
      action: { label: string; onClick(event: { preventDefault(): void }): void };
    };
    expect(action.label).toBe("Cancel");
    action.onClick({ preventDefault: () => undefined });
    expect(paste.media.cancelImport).toHaveBeenCalledExactlyOnceWith(paste.operationId);

    // One of the two came in before it stopped.
    paste.finish({ status: "media", items: [PHOTO], rejected: [] });
    expect(await paste.read).toEqual({
      status: "media",
      items: [PHOTO],
      rejected: [],
      stoppedOf: 2,
    });
  });

  it("counts a Cancel that failed as none: what came in is all of it (#3138)", async () => {
    const loading = vi.spyOn(toast, "loading");
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    setFailureLog(async () => undefined);
    const paste = pasting();
    paste.media.cancelImport.mockRejectedValue(new Error("IPC failed"));
    paste.tell({ done: 0, total: 1 });
    await vi.advanceTimersByTimeAsync(LOADING_DELAY_MS);
    const [, shown] = loading.mock.calls[0] ?? [];
    const { action } = shown as unknown as {
      action: { onClick(event: { preventDefault(): void }): void };
    };
    action.onClick({ preventDefault: () => undefined });
    await vi.advanceTimersByTimeAsync(0);
    expect(said).toHaveBeenCalledExactlyOnceWith(t("build.cancelFailed"));
    paste.finish({ status: "media", items: [PHOTO], rejected: [] });
    expect(await paste.read).toEqual({ status: "media", items: [PHOTO], rejected: [] });
    setFailureLog(undefined);
  });

  it("gives what came in when it isn't stopped", async () => {
    const paste = pasting();
    paste.tell({ done: 0, total: 1 });
    const media = { status: "media", items: [PHOTO], rejected: [] } as const;
    paste.finish({ ...media, items: [PHOTO], rejected: [] });
    expect(await paste.read).toEqual(media);
  });
});
