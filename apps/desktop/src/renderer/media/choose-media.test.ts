import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import type { MediaId, MediaMeta } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClipboardApi, ClipboardReadResult } from "../../shared/ipc/clipboard.js";
import type { MediaProgress } from "../../shared/ipc/media.js";
import { readWithNotice } from "./choose-media.js";

const PHOTO: MediaMeta = {
  id: "photo" as MediaId,
  hash: "a".repeat(64),
  name: "photo",
  fileName: "photo.jpg",
  kind: "image",
  mimeType: "image/jpeg",
  width: 640,
  height: 480,
  alt: "",
};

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
  const read = readWithNotice(clipboard, media).read();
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

  it("says it's adding to Media after a second, and its Cancel brings nothing", async () => {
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

    // One came in before it stopped: a paste is all or nothing.
    paste.finish({ status: "media", items: [PHOTO], rejected: [] });
    expect(await paste.read).toMatchObject({ status: "media", items: [] });
  });

  it("gives what came in when it isn't stopped", async () => {
    const paste = pasting();
    paste.tell({ done: 0, total: 1 });
    const media = { status: "media", items: [PHOTO], rejected: [] } as const;
    paste.finish({ ...media, items: [PHOTO], rejected: [] });
    expect(await paste.read).toEqual(media);
  });
});
