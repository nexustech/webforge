// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { McpStatus } from "../../shared/ipc/mcp.js";
import { AiAppsDialog } from "./AiAppsDialog.js";
import { AiAppsStatus, INDICATOR_EVERY_MS } from "./AiAppsStatus.js";
import { onAiAppsChanged } from "./ai-apps-changed.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const app = (name: string, connected: boolean, unasked = false) => ({
  id: crypto.randomUUID(),
  name,
  claimed: true,
  connected,
  unasked,
  addedWithKey: false,
  address: null,
});

describe("the title bar's AI apps status (4.9)", () => {
  it("shows nothing until an app connects, then names it, and opens AI apps", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: McpStatus = {
      enabled: true,
      address: "http://127.0.0.1:51234/mcp",
      moved: false,
      lost: false,
      unlisted: false,
      apps: [app("Claude", false)],
    };
    const onOpen = vi.fn();
    render(<AiAppsStatus mcp={{ status: async () => status }} onOpen={onOpen} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("button")).toBeNull();

    status = { ...status, apps: [app("Claude", true), app("Cursor", true)] };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INDICATOR_EVERY_MS);
    });

    const button = screen.getByRole("button", {
      name: "Connected AI apps: Claude and Cursor. Open AI apps.",
    });
    await userEvent.setup({ delay: null }).click(button);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("names an app connected in AI apps the moment AI apps closes, not at its next look (#1615)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: McpStatus = {
      enabled: true,
      address: "http://127.0.0.1:51234/mcp",
      moved: false,
      lost: false,
      unlisted: false,
      apps: [app("Test client", false)],
    };
    const mcp = {
      status: async () => status,
      seen: async () => null,
    } as unknown as Parameters<typeof AiAppsDialog>[0]["mcp"];
    const draw = (open: boolean) => (
      <>
        <AiAppsStatus mcp={mcp} onOpen={() => undefined} />
        <AiAppsDialog
          open={open}
          mcp={mcp}
          copyText={async () => undefined}
          notify={() => undefined}
          onClose={() => undefined}
        />
      </>
    );
    const view = render(draw(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("button", { name: /^Connected AI apps/ })).toBeNull();

    // The app connects while AI apps is open; then AI apps closes, well before the sign's next look.
    status = { ...status, apps: [app("Test client", true)] };
    view.rerender(draw(false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      screen.getByRole("button", { name: "Connected AI apps: Test client. Open AI apps." }),
    ).toBeDefined();
  });

  it("is told once as AI apps closes, not each time AI apps is drawn again while open (#1615)", async () => {
    const told = vi.fn();
    const stop = onAiAppsChanged(told);
    const mcp = {
      status: async () => undefined,
      seen: async () => null,
    } as unknown as Parameters<typeof AiAppsDialog>[0]["mcp"];
    // A new `notify` each time, as the start screen's command gives it.
    const draw = (open: boolean) => (
      <AiAppsDialog
        open={open}
        mcp={mcp}
        copyText={async () => undefined}
        notify={() => undefined}
        onClose={() => undefined}
      />
    );
    const view = render(draw(true));
    view.rerender(draw(true));
    view.rerender(draw(true));
    expect(told).not.toHaveBeenCalled();
    view.rerender(draw(false));
    expect(told).toHaveBeenCalledOnce();
    stop();
  });

  it("says an app works without asking, by its icon and to a screen reader, until it's unticked (UA-9)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const status: McpStatus = {
      enabled: true,
      address: "http://127.0.0.1:51234/mcp",
      moved: false,
      lost: false,
      unlisted: false,
      apps: [app("Claude", true, true)],
    };
    render(<AiAppsStatus mcp={{ status: async () => status }} onOpen={() => undefined} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Working without asking: Claude. Open AI apps.",
    );

    // No time runs out: still said an hour on.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_600_000);
    });
    expect(screen.getByRole("button").getAttribute("aria-label")).toMatch(/without asking/);

    // Unticked: the next look says it's only connected.
    status.apps = [app("Claude", true, false)];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INDICATOR_EVERY_MS);
    });
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Connected AI apps: Claude. Open AI apps.",
    );
  });

  it("says nothing works without asking while AI apps is off, though the tick is kept (UA-9)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const status: McpStatus = {
      enabled: false,
      address: null,
      moved: false,
      lost: false,
      unlisted: false,
      apps: [app("Claude", false, true)],
    };
    render(<AiAppsStatus mcp={{ status: async () => status }} onOpen={() => undefined} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("button")).toBeNull();

    // Turned on again: the kept tick shows once more.
    status.enabled = true;
    status.address = "http://127.0.0.1:51234/mcp";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INDICATOR_EVERY_MS);
    });
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Working without asking: Claude. Open AI apps.",
    );
  });
});

describe("the title bar's AI apps status, for a program no listed app names (AIA-19)", () => {
  const ADDRESS = "http://127.0.0.1:51234/mcp";

  /** The title bar drawn from `status`, its first look taken. */
  async function drawn(status: McpStatus) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<AiAppsStatus mcp={{ status: async () => status }} onOpen={() => undefined} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it("shows it as Unlisted AI app while it's connected, with no listed app connected", async () => {
    await drawn({
      enabled: true,
      address: ADDRESS,
      moved: false,
      lost: false,
      unlisted: true,
      apps: [app("Claude", false)],
    });
    expect(
      screen.getByRole("button", { name: "Connected AI apps: Unlisted AI app. Open AI apps." }),
    ).toBeTruthy();
  });

  it("names it after the listed apps connected", async () => {
    await drawn({
      enabled: true,
      address: ADDRESS,
      moved: false,
      lost: false,
      unlisted: true,
      apps: [app("Claude", true), app("Cursor", false)],
    });
    expect(
      screen.getByRole("button", {
        name: "Connected AI apps: Claude and Unlisted AI app. Open AI apps.",
      }),
    ).toBeTruthy();
  });

  it("shows nothing when nothing unlisted is connected, and no listed app is", async () => {
    await drawn({
      enabled: true,
      address: ADDRESS,
      moved: false,
      lost: false,
      unlisted: false,
      apps: [app("Claude", false)],
    });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
