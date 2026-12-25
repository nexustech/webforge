import { describe, expect, it, vi } from "vitest";
import { mediaChannels } from "../../shared/ipc/media.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { createImports } from "../imports-under-way.js";
import type { ProjectSession } from "../project-session.js";
import { mediaFeature } from "./media-feature.js";

const SESSION = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
const OTHER_SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const PHOTO = "a".repeat(64);

/** Media's feature, whose background thumbnails wait for `free` before each. */
function setUp() {
  const fake = fakeIpc();
  let free: () => void = () => undefined;
  const whenFree = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        free = resolve;
      }),
  );
  const readMedia = vi.fn(async () => undefined);
  const feature = mediaFeature({
    startWorker: () => {
      throw new Error("No thumbnail is made here");
    },
    session: {
      staleReason: (sessionId: string) => (sessionId === SESSION ? undefined : "stale-session"),
      forSession: vi.fn(),
      readOpenMedia: readMedia,
    } as unknown as Pick<ProjectSession, "staleReason" | "forSession" | "readOpenMedia">,
    dialogs: { chooseMediaFiles: async () => undefined },
    protocol: () => ({ handle: vi.fn() }),
    whenFree,
    imports: createImports(() => undefined),
  });
  feature.register?.(fake.ipc, trustedSender);
  const prepare = (sessionId: string, hashes: string[]) =>
    fake.invoke(mediaChannels.prepareThumbnails, sessionId, hashes);
  return { feature, prepare, whenFree, readMedia, free: () => free() };
}

describe("mediaFeature's thumbnails made in the background (#1682)", () => {
  it("makes them for the site the renderer was loaded for only", async () => {
    const { prepare, whenFree } = setUp();

    await expect(prepare(OTHER_SESSION, [PHOTO])).resolves.toBeNull();

    expect(whenFree).not.toHaveBeenCalled();
  });

  it("answers at once, waits for exports and publishes, and stops when the site closes", async () => {
    const { feature, prepare, whenFree, readMedia, free } = setUp();

    await expect(prepare(SESSION, [PHOTO])).resolves.toBeNull();
    await vi.waitFor(() => expect(whenFree).toHaveBeenCalledTimes(1));
    feature.site?.closed?.();
    free();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(readMedia).not.toHaveBeenCalled();
  });

  it("goes on once the computer is free", async () => {
    const { prepare, whenFree, readMedia, free } = setUp();

    await prepare(SESSION, [PHOTO]);
    await vi.waitFor(() => expect(whenFree).toHaveBeenCalledTimes(1));
    free();

    await vi.waitFor(() => expect(readMedia).toHaveBeenCalledWith(PHOTO));
  });
});
