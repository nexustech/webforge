import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { heicHeader, pngHeader } from "@webforge/model/testing";
import { ProjectStore, SiteFileWriter } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clipboardChannels } from "../shared/ipc/clipboard.js";
import {
  createElementClipboard,
  type ElementClipboard,
  type SystemClipboard,
} from "./clipboard.js";
import { type ClipboardDeps, clipboardFeature } from "./clipboard-ipc.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { createImports } from "./imports-under-way.js";
import { IPC_FAILED } from "./ipc.js";
import { sessionForTest } from "./project-session.test-helper.js";
import { setUsageSink } from "./usage/usage.js";

const SESSION = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
const LATE = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
/** A 1×1 PNG, as a copied screenshot would be. */
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);

/** The paste's operation. */
const OP = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";

const tempDir = tempDirFactory("webforge-clipboard-ipc-");
afterEach(() => {
  vi.restoreAllMocks();
});

/** The clipboard's calls, registered as the app registers them (#1981). */
function handlers(
  clipboard: ElementClipboard,
  session: ClipboardDeps["session"],
  writeText: (text: string) => void = vi.fn(),
) {
  const fake = fakeIpc();
  clipboardFeature({
    clipboard,
    session,
    writeText,
    imports: createImports(vi.fn()),
  }).register?.(fake.ipc, trustedSender);
  return fake;
}

describe("clipboardFeature (1.25)", () => {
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
  } as unknown as ClipboardDeps["session"];

  it("copies and pastes for a renderer loaded for the open site, through that session's site", async () => {
    const fake = clipboard();
    const { invoke } = handlers(fake, session);

    await expect(invoke(clipboardChannels.write, SESSION, elements)).resolves.toEqual({
      status: "copied",
    });
    await expect(invoke(clipboardChannels.read, SESSION, OP)).resolves.toEqual({ status: "empty" });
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

  it("refuses a renderer loaded for a site another one has replaced (R6)", async () => {
    const fake = clipboard();
    const { invoke } = handlers(fake, session);

    await expect(invoke(clipboardChannels.write, LATE, elements)).resolves.toEqual({
      status: "failed",
      reason: "stale-session",
    });
    // A paste can import images into the open site: refused as well.
    await expect(invoke(clipboardChannels.read, LATE, OP)).resolves.toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(fake.write).not.toHaveBeenCalled();
    expect(fake.read).not.toHaveBeenCalled();
  });

  it("counts what was pasted and refused, once each time and by its reason only (#2964)", async () => {
    const dir = tempDir();
    const project = sessionForTest();
    const opened = await project.create(join(dir, "Bakery.wforge"));
    if (opened.status !== "opened") throw new Error("not opened");
    const photo = join(dir, "IMG_1234.heic");
    writeFileSync(photo, heicHeader());
    const system: SystemClipboard = {
      writeElements: async () => undefined,
      read: vi
        .fn<SystemClipboard["read"]>()
        // Last, a copied picture with more pixels than Media takes.
        .mockResolvedValueOnce({ kind: "files", paths: [photo] })
        .mockResolvedValueOnce({ kind: "files", paths: [photo] })
        .mockResolvedValueOnce({ kind: "image", png: pngHeader(20_000, 10_001) }),
      holdsElements: async () => true,
    };
    const { invoke } = handlers(createElementClipboard(system, join(dir, "kept")), project);
    const counted = vi.fn();
    setUsageSink(counted);
    try {
      const paste = () => invoke(clipboardChannels.read, opened.project.sessionId, OP);
      await expect(paste()).resolves.toMatchObject({
        status: "media",
        rejected: [{ fileName: "IMG_1234.heic", reason: "heic" }],
      });
      await paste();
      await paste();
    } finally {
      setUsageSink(undefined);
      await project.close();
    }

    const once = [{ kind: "filesFailed", reasons: ["heic"] }];
    expect(counted.mock.calls).toEqual([
      once,
      once,
      [{ kind: "filesFailed", reasons: ["too-large"] }],
    ]);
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

    const pasted = invoke(clipboardChannels.read, opened.project.sessionId, OP);
    await project.create(join(dir, "Florist.wforge"));
    answer({ kind: "image", png: PNG });

    await expect(pasted).resolves.toEqual({ status: "failed", reason: "stale-session" });
    expect(store).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(writeBlobs).not.toHaveBeenCalled();
    await project.close();
  });
});
