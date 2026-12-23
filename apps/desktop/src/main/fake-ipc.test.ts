import { describe, expect, it, vi } from "vitest";
import { versionsChannels } from "../shared/ipc/versions.js";
import type { ResponseOf } from "../shared/ipc-api.js";
import { fakeIpc, TEST_APP_URL, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED, registerDomain } from "./ipc.js";

vi.mock("./log.js", () => ({ log: { error: vi.fn() }, logFailure: vi.fn() }));

const SESSION = "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10";
const LISTED: ResponseOf<typeof versionsChannels.list> = { status: "ok", versions: [], bytes: 0 };

/** A fake with Version History's list registered as main registers it. */
function listing() {
  const fake = fakeIpc();
  const list = vi.fn(
    async (_sessionId: string): Promise<ResponseOf<typeof versionsChannels.list>> => LISTED,
  );
  registerDomain(fake.ipc, trustedSender, { list: versionsChannels.list }, { list: list });
  return { fake, list };
}

describe("fakeIpc (#1981)", () => {
  it("calls a handler by its contract entry, from the app's page, answering what it answers", async () => {
    const { fake, list } = listing();

    expect(await fake.invoke(versionsChannels.list, SESSION)).toEqual(LISTED);
    expect(list).toHaveBeenCalledWith(SESSION);
    expect(fake.channels()).toEqual([versionsChannels.list.channel]);
  });

  it("is refused, as the app refuses it, from another frame or outside the contract", async () => {
    const { fake, list } = listing();

    await expect(
      fake.invokeFrom("https://example.com/", versionsChannels.list, SESSION),
    ).rejects.toThrow(IPC_FAILED);
    // Another page of the app's own protocol: refused by the path, not the protocol.
    await expect(
      fake.invokeFrom("file:///app/other.html", versionsChannels.list, SESSION),
    ).rejects.toThrow(IPC_FAILED);
    await expect(fake.invokeRaw(versionsChannels.list, "not a session")).rejects.toThrow(
      IPC_FAILED,
    );
    expect(list).not.toHaveBeenCalled();
    // The same through invokeRaw, from the app's page and inside the contract, goes through.
    expect(await fake.invokeRaw(versionsChannels.list, SESSION)).toEqual(LISTED);
  });

  it("fails for a call nothing handles, and for a second handler on one channel", async () => {
    const { fake } = listing();

    await expect(
      fake.invoke(versionsChannels.save, SESSION, { name: "A", reason: "manual" }),
    ).rejects.toThrow(`No handler for ${versionsChannels.save.channel}`);
    expect(() =>
      registerDomain(
        fake.ipc,
        trustedSender,
        { list: versionsChannels.list },
        { list: async () => LISTED },
      ),
    ).toThrow("second handler");
  });

  it("calls from the page it's given, and trusts that page only", async () => {
    const page = "webforge-app://editor/index.html";
    const fake = fakeIpc(page);
    // Its own check trusts the page it calls from, and only that page.
    expect(fake.trustedSender(page)).toBe(true);
    expect(fake.trustedSender(TEST_APP_URL)).toBe(false);
    registerDomain(
      fake.ipc,
      fake.trustedSender,
      { list: versionsChannels.list },
      { list: async () => LISTED },
    );

    expect(await fake.invoke(versionsChannels.list, SESSION)).toEqual(LISTED);
    await expect(fake.invokeFrom(TEST_APP_URL, versionsChannels.list, SESSION)).rejects.toThrow(
      IPC_FAILED,
    );
  });

  it("trusts the app's page only, by main's own check", () => {
    expect(trustedSender(TEST_APP_URL)).toBe(true);
    expect(trustedSender("file:///app/help.html")).toBe(false);
    expect(trustedSender("https://example.com/")).toBe(false);
  });
});
