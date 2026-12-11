import { join } from "node:path";
import { ProjectStore, SiteFileWriter } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clipboardChannels } from "../shared/ipc/clipboard.js";
import {
  createElementClipboard,
  type ElementClipboard,
  type SystemClipboard,
} from "./clipboard.js";
import { registerClipboardHandlers } from "./clipboard-ipc.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { sessionForTest } from "./project-session.test-helper.js";

const SESSION = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
const LATE = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
/** A 1×1 PNG, as a copied screenshot would be. */
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);

const tempDir = tempDirFactory("webforge-clipboard-ipc-");
afterEach(() => {
  vi.restoreAllMocks();
});

/** The clipboard's calls, registered as the app registers them (#1981). */
function handlers(
  clipboard: ElementClipboard,
  session: Parameters<typeof registerClipboardHandlers>[3],
  writeText: (text: string) => void = vi.fn(),
  copySecret: (secret: string) => Promise<void> = vi.fn(async () => undefined),
) {
  const fake = fakeIpc();
  registerClipboardHandlers(fake.ipc, trustedSender, clipboard, session, writeText, copySecret);
  return fake;
}

describe("registerClipboardHandlers (1.25)", () => {
  const elements = { nodes: [{ type: "Heading", props: { id: "h" } }], media: [] };
  const site = { current: () => null, readMedia: () => undefined };
  const clipboard = () =>
    ({
      write: vi.fn(async () => ({ status: "copied" }) as const),
      read: vi.fn(async () => ({ status: "empty" }) as const),
    }) as unknown as ElementClipboard;
  const session = {
    staleReason: (sessionId: string) => (sessionId === SESSION ? undefined : "stale-session"),
    forSession: () => site,
  } as unknown as Parameters<typeof registerClipboardHandlers>[3];

  it("copies and pastes for a renderer loaded for the open site, through that session's site", async () => {
    const fake = clipboard();
    const { invoke } = handlers(fake, session);

    await expect(invoke(clipboardChannels.write, SESSION, elements)).resolves.toEqual({
      status: "copied",
    });
    await expect(invoke(clipboardChannels.read, SESSION)).resolves.toEqual({ status: "empty" });
    expect(fake.write).toHaveBeenCalledWith(site, elements);
    expect(fake.read).toHaveBeenCalledWith(site, expect.any(Object));
  });

  it("copies text, the CSS tab's (3.14)", async () => {
    const writeText = vi.fn();
    const { invoke, invokeRaw } = handlers(clipboard(), session, writeText);

    expect(await invoke(clipboardChannels.copyText, ".p-4 { padding: 1rem; }")).toBeNull();
    expect(writeText).toHaveBeenCalledWith(".p-4 { padding: 1rem; }");
    await expect(invokeRaw(clipboardChannels.copyText, 42)).rejects.toThrow(IPC_FAILED);
  });

  it("copies a secret, an AI app's key, through the secret clipboard (4.9)", async () => {
    const copySecret = vi.fn(async () => undefined);
    const { invoke } = handlers(clipboard(), session, vi.fn(), copySecret);

    expect(await invoke(clipboardChannels.copySecret, "k".repeat(43))).toBeNull();
    expect(copySecret).toHaveBeenCalledWith("k".repeat(43));
    await expect(invoke(clipboardChannels.copySecret, "")).rejects.toThrow(IPC_FAILED);
    await expect(invoke(clipboardChannels.copySecret, "k".repeat(257))).rejects.toThrow(IPC_FAILED);
  });

  it("refuses a renderer loaded for a site another one has replaced (R6)", async () => {
    const fake = clipboard();
    const { invoke } = handlers(fake, session);

    await expect(invoke(clipboardChannels.write, LATE, elements)).resolves.toEqual({
      status: "failed",
      reason: "stale-session",
    });
    // A paste can import images into the open site: refused as well.
    await expect(invoke(clipboardChannels.read, LATE)).resolves.toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(fake.write).not.toHaveBeenCalled();
    expect(fake.read).not.toHaveBeenCalled();
  });

  it("stores nothing in a site a hand-off opened while the clipboard was being read (R6)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const dir = tempDir();
    const project = sessionForTest();
    const opened = await project.create(join(dir, "Bakery.wforge"));
    if (opened.status !== "opened") throw new Error("not opened");
    // The clipboard answers only once the hand-off below has opened another site.
    let answer: (value: Awaited<ReturnType<SystemClipboard["read"]>>) => void = () => undefined;
    const system: SystemClipboard = {
      writeElements: async () => undefined,
      read: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      holdsElements: async () => true,
    };
    const { invoke } = handlers(createElementClipboard(system, join(dir, "kept")), project);
    // Nothing reaches the file, whichever way the bytes would be stored.
    const store = vi.spyOn(ProjectStore.prototype, "putAsset");
    const write = vi.spyOn(SiteFileWriter.prototype, "putAll");
    const writeBlobs = vi.spyOn(SiteFileWriter.prototype, "putBlobs");

    const pasted = invoke(clipboardChannels.read, opened.project.sessionId);
    await project.create(join(dir, "Florist.wforge"));
    answer({ kind: "image", png: PNG });

    await expect(pasted).resolves.toEqual({ status: "failed", reason: "stale-session" });
    expect(store).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(writeBlobs).not.toHaveBeenCalled();
    await project.close();
  });
});
