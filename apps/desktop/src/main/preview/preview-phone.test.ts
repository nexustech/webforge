import { afterEach, describe, expect, it, vi } from "vitest";
import { ADDRESS_CHECK_MS, createAddressWatch } from "./preview-phone.js";

afterEach(() => {
  vi.useRealTimers();
});

/** A server whose phone listener only records that it was stopped. */
const serverOf = () => ({ stop: vi.fn(async (_scope: "local" | "network") => undefined) });

describe("createAddressWatch (S9)", () => {
  it("stops the phone's listener once the computer no longer has its address, telling the window first", async () => {
    vi.useFakeTimers();
    const ours = new Set(["192.168.1.23"]);
    const told: string[] = [];
    const server = serverOf();
    server.stop.mockImplementation(async () => {
      told.push("stopped");
    });
    const watch = createAddressWatch({
      hasAddress: (address) => ours.has(address),
      phoneStopped: () => told.push("window"),
    });

    watch.watch("192.168.1.23", server);
    // Still this computer's: nothing stops.
    await vi.advanceTimersByTimeAsync(ADDRESS_CHECK_MS * 3);
    expect(told).toEqual([]);

    // Off that network: the address isn't the computer's any more.
    ours.clear();
    await vi.advanceTimersByTimeAsync(ADDRESS_CHECK_MS);
    expect(told).toEqual(["window", "stopped"]);
    expect(server.stop).toHaveBeenCalledExactlyOnceWith("network");
    // And it's checked no more.
    await vi.advanceTimersByTimeAsync(ADDRESS_CHECK_MS * 3);
    expect(server.stop).toHaveBeenCalledOnce();
  });

  it("checks no more once stopped, or once a new address replaces it", async () => {
    vi.useFakeTimers();
    const hasAddress = vi.fn((_address: string) => false);
    const phoneStopped = vi.fn();
    const watch = createAddressWatch({ hasAddress, phoneStopped });
    const first = serverOf();

    watch.watch("192.168.1.23", first);
    watch.stop();
    await vi.advanceTimersByTimeAsync(ADDRESS_CHECK_MS * 3);
    expect(hasAddress).not.toHaveBeenCalled();
    expect(first.stop).not.toHaveBeenCalled();

    // A new address's check replaces the last: only it is checked, and only its server stopped.
    const second = serverOf();
    watch.watch("192.168.1.23", first);
    watch.watch("10.0.0.5", second);
    await vi.advanceTimersByTimeAsync(ADDRESS_CHECK_MS);
    expect(hasAddress.mock.calls).toEqual([["10.0.0.5"]]);
    expect(first.stop).not.toHaveBeenCalled();
    expect(second.stop).toHaveBeenCalledExactlyOnceWith("network");
    expect(phoneStopped).toHaveBeenCalledOnce();
  });
});
