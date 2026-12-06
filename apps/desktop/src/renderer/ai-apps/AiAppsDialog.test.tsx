// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";
import type { ShellKind } from "../../shared/mcp-setup.js";
import { AiAppsDialog, STATUS_EVERY_MS } from "./AiAppsDialog.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CLAUDE = {
  id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
  name: "Claude",
  claimed: true,
  connected: false,
  unaskedUntil: null,
};
const KEY = "k".repeat(43);
const ADDRESS = "http://127.0.0.1:51234/mcp";

/** Main's side of AI apps, changing as asked; each call a spy. */
function fakeMcp(start: Partial<McpStatus> = {}) {
  let status: McpStatus = {
    enabled: true,
    address: ADDRESS,
    moved: false,
    apps: [CLAUDE],
    ...start,
  };
  const mcp = {
    status: vi.fn(async () => status),
    setEnabled: vi.fn(async (enabled: boolean) => {
      status = { ...status, enabled, address: enabled ? ADDRESS : null };
      return status;
    }),
    seenMoved: vi.fn<McpApi["seenMoved"]>(async () => undefined),
    setUnasked: vi.fn(async (id: string, minutes: number | null) => {
      const until = minutes === null ? null : 1_000_000 + minutes * 60_000;
      status = {
        ...status,
        apps: status.apps.map((app) => (app.id === id ? { ...app, unaskedUntil: until } : app)),
      };
      return status;
    }),
    add: vi.fn<McpApi["add"]>(async (name) => {
      const app = {
        id: "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5",
        name,
        claimed: false,
        connected: false,
        unaskedUntil: null,
      };
      status = { ...status, apps: [...status.apps, app] };
      return { status: "paired", app, key: KEY, address: ADDRESS };
    }),
    install: vi.fn<McpApi["install"]>(async () => ({ status: "opened" })),
    remove: vi.fn(async (id: string) => {
      status = { ...status, apps: status.apps.filter((app) => app.id !== id) };
      return status;
    }),
  } satisfies McpApi;
  return {
    mcp,
    connect: (id: string) => {
      status = {
        ...status,
        apps: status.apps.map((app) => (app.id === id ? { ...app, connected: true } : app)),
      };
    },
  };
}

function setUp(
  start: Partial<McpStatus> = {},
  extra: {
    readonly shell?: ShellKind;
    readonly now?: () => number;
    readonly siteOpen?: boolean;
  } = {},
) {
  const fake = fakeMcp(start);
  const copyText = vi.fn(async () => null);
  const copySecret = vi.fn(async () => null);
  const notify = vi.fn();
  render(
    <AiAppsDialog
      open
      mcp={fake.mcp}
      copyText={copyText}
      copySecret={copySecret}
      notify={notify}
      onClose={() => undefined}
      {...extra}
    />,
  );
  const dialog = () => within(screen.getByRole("dialog", { name: "AI Apps" }));
  return { ...fake, copyText, copySecret, notify, dialog, user: userEvent.setup({ delay: null }) };
}

describe("an app working without asking, in AI apps (5.35, UA-2)", () => {
  it("lets an app work without asking for a while, by keyboard, says until when, and ends it", async () => {
    const { mcp, dialog, user } = setUp({}, { siteOpen: true, now: () => 1_000_000 });
    const choice = await waitFor(() =>
      dialog().getByRole("combobox", { name: "Work without asking: Claude" }),
    );
    expect((choice as HTMLSelectElement).value).toBe("asks");

    choice.focus();
    await user.selectOptions(choice, "For an hour");
    expect(mcp.setUnasked).toHaveBeenCalledWith(CLAUDE.id, 60);
    const until = new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(
      new Date(1_000_000 + 3_600_000),
    );
    await waitFor(() =>
      expect(dialog().getByRole("option", { name: `Yes, until ${until}` })).toBeTruthy(),
    );
    expect((choice as HTMLSelectElement).value).toBe("on");

    await user.selectOptions(choice, "No, ask first");
    expect(mcp.setUnasked).toHaveBeenLastCalledWith(CLAUDE.id, null);
    await waitFor(() => expect((choice as HTMLSelectElement).value).toBe("asks"));
  });

  it("offers no such choice with no site open, as from the start screen", async () => {
    const { dialog } = setUp();
    await waitFor(() => expect(dialog().getByText("Claude")).toBeTruthy());
    expect(dialog().queryByRole("combobox", { name: /Work without asking/ })).toBeNull();
  });
});

describe("AI apps says where what an app reads goes (#1747, UR-7)", () => {
  const SENT =
    "An app you add reads your site's content to work on it, and may send what it reads to the company that makes it. What it reads goes from Webforge to the app on this computer, not to the makers of Webforge.";
  const PEOPLE =
    "If your site holds other people's details, such as names in testimonials, staff or contact details, an app may read them. Only add an app you trust with your site.";

  it("before any app is added, with AI apps off", async () => {
    const { dialog } = setUp({ enabled: false, address: null, apps: [] });
    await waitFor(() => expect(dialog().getByText(SENT)).toBeTruthy());
    expect(dialog().getByText(PEOPLE)).toBeTruthy();
    // Add AI App… can't be used while it's off: the step that works now (UI rules §8.1).
    expect(
      dialog().getByText("No AI apps yet. Turn on “Let AI apps connect”, then add one."),
    ).toBeTruthy();
  });

  it("and still once an app is added", async () => {
    const { dialog } = setUp();
    await waitFor(() => expect(dialog().getByText("Claude")).toBeTruthy());
    expect(dialog().getByText(SENT)).toBeTruthy();
    expect(dialog().getByText(PEOPLE)).toBeTruthy();
  });
});

describe("AI apps (4.9)", () => {
  it("lists each paired app with whether it's connected, and shows it connecting live", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { dialog, connect } = setUp();
    await waitFor(() => expect(dialog().getByText("Claude")).toBeTruthy());
    expect(dialog().getByText("Not connected")).toBeTruthy();

    connect(CLAUDE.id);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });

    expect(dialog().getByText("Connected")).toBeTruthy();
  });

  it("says the address changed while it's open, and tells main it was seen (S27, #794)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { dialog, mcp } = setUp({ moved: true });
    await waitFor(() => expect(dialog().getByText(/address for AI apps has changed/)).toBeTruthy());
    expect(mcp.seenMoved).toHaveBeenCalled();

    // Main has forgotten it; the dialog still says it until it closes.
    mcp.status.mockResolvedValue({ enabled: true, address: ADDRESS, moved: false, apps: [CLAUDE] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(dialog().getByText(/address for AI apps has changed/)).toBeTruthy();
  });

  it("opens again without last time's moved note, once main has forgotten it (#990)", async () => {
    const fake = fakeMcp({ moved: true });
    const dialogWith = (open: boolean) => (
      <AiAppsDialog
        open={open}
        mcp={fake.mcp}
        copyText={vi.fn(async () => null)}
        copySecret={vi.fn(async () => null)}
        notify={vi.fn()}
        onClose={() => undefined}
      />
    );
    const { rerender } = render(dialogWith(true));
    expect(await screen.findByText(/address for AI apps has changed/)).toBeTruthy();
    fake.mcp.status.mockResolvedValue({ enabled: true, address: ADDRESS, moved: false, apps: [] });

    rerender(dialogWith(false));
    rerender(dialogWith(true));

    expect(screen.queryByText(/address for AI apps has changed/)).toBeNull();
  });

  it("adds the app on Enter in its name, as Add does (#1744)", async () => {
    const { dialog, mcp, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    const name = dialog().getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "My laptop{Enter}");

    expect(mcp.add).toHaveBeenCalledWith("My laptop", "claude");
    expect(await dialog().findByText(KEY)).toBeTruthy();
  });

  it("adds the app once while it's being added, Enter held down or Add pressed again (#1744)", async () => {
    const { dialog, mcp, user } = setUp();
    const added = mcp.add.getMockImplementation();
    let pair: () => void = () => undefined;
    mcp.add.mockImplementationOnce(
      (name, kind) =>
        new Promise((resolve) => {
          pair = () => resolve(added?.(name, kind) ?? Promise.reject(new Error("no mock")));
        }),
    );
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    const name = dialog().getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "My laptop{Enter}{Enter}");
    await user.click(dialog().getByRole("button", { name: "Add" }));
    pair();

    expect(await dialog().findByText(KEY)).toBeTruthy();
    expect(mcp.add).toHaveBeenCalledTimes(1);
  });

  it("adds Claude Desktop, with its key once to copy and its extension to install", async () => {
    const { dialog, mcp, copySecret, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    // Claude Desktop first, named so already.
    expect(
      dialog().getByRole("radio", { name: "Claude Desktop" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty(
      "value",
      "Claude Desktop",
    );
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("Claude Desktop", "claude");
    expect(await dialog().findByText(KEY)).toBeTruthy();
    // The extension holds the address: none to copy.
    // Its panel has none: only the line under the switch shows it (#1624).
    expect(
      within(dialog().getByRole("region", { name: /is added$/ })).queryByText(ADDRESS),
    ).toBeNull();
    expect(dialog().getByText(/paste the key into Key/)).toBeTruthy();
    await user.click(dialog().getByRole("button", { name: "Copy the key" }));
    expect(copySecret).toHaveBeenCalledWith(KEY);
    await user.click(dialog().getByRole("button", { name: "Install in Claude Desktop" }));
    expect(mcp.install).toHaveBeenCalledWith("1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5");
    await waitFor(() =>
      expect(
        dialog()
          .getAllByRole("status")
          .some((status) =>
            /Claude Desktop is opening the extension/.test(status.textContent ?? ""),
          ),
      ).toBe(true),
    );

    mcp.install.mockResolvedValueOnce({ status: "shown" });
    await user.click(dialog().getByRole("button", { name: "Install in Claude Desktop" }));
    expect(await dialog().findByText(/Nothing opened the extension/)).toBeTruthy();

    // Its key waited too long, and it went: adding it again is what helps, not trying again.
    mcp.install.mockResolvedValueOnce({ status: "unknown" });
    await user.click(dialog().getByRole("button", { name: "Install in Claude Desktop" }));
    expect(
      await dialog().findByText(
        "Its key wasn't used within 5 minutes, so “Claude Desktop” was removed. Add it again, then install its new extension.",
      ),
    ).toBeTruthy();
  });

  it("adds another app, showing its key once to copy, with the address to give it", async () => {
    const { dialog, mcp, copyText, copySecret, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    expect(
      dialog().getByText("The app will read and change the sites you open in Webforge."),
    ).toBeTruthy();
    await user.click(dialog().getByRole("radio", { name: "Another app" }));
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "");
    await user.type(dialog().getByRole("textbox", { name: "Name" }), "Cursor");
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("Cursor", "other");
    expect(await dialog().findByText(KEY)).toBeTruthy();
    // Its panel's own address row, as well as the line under the switch (#1624).
    const panel = within(dialog().getByRole("region", { name: "“Cursor” is added" }));
    expect(panel.getByText(ADDRESS)).toBeTruthy();
    expect(dialog().getByText(/You won't see it again/)).toBeTruthy();
    // It can't check who answers at the address: the dialog says so.
    expect(dialog().getByText(/another program on this computer could answer/)).toBeTruthy();
    expect(dialog().queryByRole("button", { name: "Install in Claude Desktop" })).toBeNull();
    await user.click(dialog().getByRole("button", { name: "Copy the key" }));
    // The key as a secret, out of clipboard history and cleared in a minute; never as plain text.
    expect(copySecret).toHaveBeenCalledWith(KEY);
    expect(copyText).not.toHaveBeenCalled();
    expect(dialog().getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(dialog().getByText(/cleared from the clipboard/)).toBeTruthy();
    // Waiting for it to use its key, with the time the key has left (#1245).
    expect(dialog().getByText(/Waiting for Cursor to connect/)).toBeTruthy();
    await user.click(panel.getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenCalledWith(ADDRESS);

    // Done: the key is gone, for good.
    await user.click(dialog().getByRole("button", { name: "Done" }));
    expect(dialog().queryByText(KEY)).toBeNull();
    expect(dialog().getByText("Waiting for its key")).toBeTruthy();
  });

  it("adds Claude Code as another app is added, with a command to run that has no key (5.13)", async () => {
    const { dialog, mcp, copyText, copySecret, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
    // Its name offered in place of Claude Desktop's.
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "Claude Code");
    await user.click(dialog().getByRole("button", { name: "Add" }));

    // Paired directly, as Another app is: the same key, limits and removal.
    expect(mcp.add).toHaveBeenCalledWith("Claude Code", "claudeCode");
    expect(await dialog().findByText(KEY)).toBeTruthy();
    const command = `claude mcp add --transport http --scope user webforge ${ADDRESS} --header 'Authorization: Bearer \${WEBFORGE_KEY}'`;
    expect(dialog().getByText(command)).toBeTruthy();
    expect(command).not.toContain(KEY);
    expect(dialog().getAllByText(/WEBFORGE_KEY/).length).toBeGreaterThan(1);
    expect(dialog().getByText(/another program on this computer could answer/)).toBeTruthy();
    await user.click(dialog().getByRole("button", { name: "Copy the add command" }));
    expect(copyText).toHaveBeenCalledWith(command);
    await user.click(dialog().getByRole("button", { name: "Copy the key" }));
    expect(copySecret).toHaveBeenCalledWith(KEY);
    expect(copyText).not.toHaveBeenCalledWith(KEY);
  });

  it("gives Claude Code three steps, each with what it copies, the key command for this computer's shell (#1245)", async () => {
    for (const [shell, keyCommand] of [
      ["posix", "read -rs WEBFORGE_KEY && export WEBFORGE_KEY"],
      [
        "powershell",
        "$env:WEBFORGE_KEY = [Net.NetworkCredential]::new('', (Read-Host 'Key' -AsSecureString)).Password",
      ],
    ] as const) {
      const { dialog, copyText, copySecret, user } = setUp({}, { shell });
      await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
      await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
      await user.click(dialog().getByRole("button", { name: "Add" }));
      await dialog().findByText(KEY);

      const steps = dialog()
        .getAllByRole("listitem")
        .filter((item) => item.closest("ol"));
      // On Windows, each step names PowerShell, where its commands run (#1367).
      const where = shell === "powershell" ? "PowerShell" : "a terminal";
      const same = shell === "powershell" ? "the same PowerShell window" : "the same terminal";
      const that = shell === "powershell" ? "that PowerShell window" : "that terminal";
      expect(steps.map((step) => step.textContent)).toEqual([
        expect.stringContaining(`run this command in ${where}.`),
        expect.stringMatching(new RegExp(`^In ${same}, give it the key`)),
        expect.stringMatching(new RegExp(`^Start Claude Code in ${that} before`)),
      ]);
      // The key command for this shell, with no key in it: it waits for the key to be pasted.
      expect(within(steps[1] as HTMLElement).getByText(keyCommand)).toBeTruthy();
      expect(keyCommand).not.toContain(KEY);
      // The key that ends the line, as this computer's keyboard names it.
      expect(steps[1]?.textContent).toContain(
        shell === "powershell" ? "press Enter" : "press Return",
      );
      await user.click(dialog().getByRole("button", { name: "Copy the key command" }));
      expect(copyText).toHaveBeenLastCalledWith(keyCommand);
      // The key, as a secret, from its own button in that step.
      await user.click(
        within(steps[1] as HTMLElement).getByRole("button", { name: "Copy the key" }),
      );
      expect(copySecret).toHaveBeenCalledWith(KEY);
      cleanup();
    }
  });

  it("counts down the key's time while it waits, then says when the app has connected (#1245)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let time = 1_000_000;
    const { dialog, connect, user } = setUp({ apps: [] }, { now: () => time });
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
    await user.click(dialog().getByRole("button", { name: "Add" }));
    await dialog().findByText(KEY);
    await waitFor(() =>
      expect(dialog().getByText(/Waiting for Claude Code to connect/).textContent).toContain(
        "5:00",
      ),
    );

    time += 65_000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(dialog().getByText(/Waiting for Claude Code/).textContent).toContain("3:55");

    // Connected, without the dialog being closed: shown at its next look at the apps.
    connect("1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(dialog().getByText("Claude Code is connected.")).toBeTruthy();
  });

  it("says a new app's key ran out once AI apps no longer lists it (#1245)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { dialog, mcp, user } = setUp({ apps: [] });
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
    await user.click(dialog().getByRole("button", { name: "Add" }));
    await dialog().findByText(KEY);

    // Main revoked the unused key and removed the app.
    mcp.status.mockResolvedValue({ enabled: true, address: ADDRESS, moved: false, apps: [] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(
      dialog().getByText(
        "Its key wasn't used within 5 minutes, so “Claude Code” was removed. Add it again.",
      ),
    ).toBeTruthy();
  });

  it("adds VS Code as another app is added, and opens its install link (5.13)", async () => {
    const { dialog, mcp, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "VS Code (GitHub Copilot)" }));
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "VS Code");
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("VS Code", "vscode");
    expect(await dialog().findByText(KEY)).toBeTruthy();
    // The link holds the address: none to copy.
    // Its panel has none: only the line under the switch shows it (#1624).
    expect(
      within(dialog().getByRole("region", { name: /is added$/ })).queryByText(ADDRESS),
    ).toBeNull();
    expect(dialog().getByText(/another program on this computer could answer/)).toBeTruthy();
    await user.click(dialog().getByRole("button", { name: "Install in VS Code" }));
    expect(mcp.install).toHaveBeenCalledWith("1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5");
    expect(await dialog().findByText(/VS Code is opening Webforge's server/)).toBeTruthy();

    mcp.install.mockResolvedValueOnce({ status: "failed" });
    await user.click(dialog().getByRole("button", { name: "Install in VS Code" }));
    expect(await dialog().findByText(/VS Code didn't open/)).toBeTruthy();

    mcp.install.mockResolvedValueOnce({ status: "unknown" });
    await user.click(dialog().getByRole("button", { name: "Install in VS Code" }));
    expect(
      await dialog().findByText(
        "Its key wasn't used within 5 minutes, so “VS Code” was removed. Add it again.",
      ),
    ).toBeTruthy();
  });

  it("keeps a name the person typed when they choose another app, and swaps an offered one", async () => {
    const { dialog, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "VS Code (GitHub Copilot)" }));
    await user.click(dialog().getByRole("radio", { name: "Another app" }));
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "");
    await user.type(dialog().getByRole("textbox", { name: "Name" }), "My editor");
    await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "My editor");
  });

  it("says why an app wasn't added, and adds nothing while AI apps is off", async () => {
    const { dialog, mcp, user } = setUp();
    mcp.add.mockResolvedValueOnce({ status: "name-taken" });
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.clear(dialog().getByRole("textbox", { name: "Name" }));
    await user.type(dialog().getByRole("textbox", { name: "Name" }), "Claude");
    await user.click(dialog().getByRole("button", { name: "Add" }));
    expect(
      await dialog().findByText("Another AI app has that name. Give this one another."),
    ).toBeTruthy();

    cleanup();
    const off = setUp({ enabled: false, address: null });
    const add = await off.dialog().findByRole("button", { name: "Add AI App…" });
    // Off, but reachable, saying why to the keyboard and a screen reader too (#1451).
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(add.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "AI apps can't connect: turn on “Let AI apps connect” first.",
    );
    await off.user.click(add);
    expect(off.dialog().queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("turns AI apps on and off at once", async () => {
    const { dialog, mcp, user } = setUp({ enabled: false, address: null });
    await user.click(await dialog().findByRole("checkbox", { name: "Let AI apps connect" }));

    expect(mcp.setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() =>
      expect(
        dialog().getByRole("button", { name: "Add AI App…" }).getAttribute("aria-disabled"),
      ).toBe("false"),
    );
    // On, it has no reason to give.
    expect(
      dialog().getByRole("button", { name: "Add AI App…" }).hasAttribute("aria-describedby"),
    ).toBe(false);
  });

  it("removes an app after asking, cutting it off", async () => {
    const { dialog, mcp, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Remove “Claude”…" }));
    const question = within(await screen.findByRole("alertdialog", { name: "Remove “Claude”?" }));
    await user.click(question.getByRole("button", { name: "Remove" }));

    expect(mcp.remove).toHaveBeenCalledWith(CLAUDE.id);
    expect(
      await dialog().findByText(/^No AI apps yet\. Add one to let it work on your site\./),
    ).toBeTruthy();
  });

  it("says when the address has moved and the apps must be added again", async () => {
    const { dialog } = setUp({ moved: true });
    expect(await dialog().findByText(/address for AI apps has changed/)).toBeTruthy();
  });
});

describe("the address for AI apps, under Let AI apps connect (#1624)", () => {
  const line = (dialog: () => ReturnType<typeof within>) =>
    within(dialog().getByRole("region", { name: "Address for AI apps" }));

  it("shows the address while AI apps is on, and copies it as plain text, never as the key", async () => {
    const { dialog, copyText, copySecret, user } = setUp();
    const shown = await waitFor(() => line(dialog));
    expect(shown.getByText(ADDRESS)).toBeTruthy();
    expect(shown.getByText(/if an app stops connecting, check it uses this one/)).toBeTruthy();
    // The address alone: no key, and nothing to send with it.
    expect(shown.queryByText(/Bearer/)).toBeNull();

    await user.click(shown.getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenCalledWith(ADDRESS);
    expect(copySecret).not.toHaveBeenCalled();
    expect(shown.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("shows no address while AI apps is off, and shows it once it's turned on", async () => {
    const { dialog, user } = setUp({ enabled: false, address: null });
    const box = await dialog().findByRole("checkbox", { name: "Let AI apps connect" });
    expect(dialog().queryByRole("region", { name: "Address for AI apps" })).toBeNull();
    expect(dialog().queryByRole("alert")).toBeNull();

    await user.click(box);
    expect(await waitFor(() => line(dialog).getByText(ADDRESS))).toBeTruthy();
  });

  it("says nothing can connect when it's on with no address, but not while it's being turned on", async () => {
    const { dialog, mcp, user } = setUp({ enabled: false, address: null });
    let answer: (status: McpStatus) => void = () => undefined;
    mcp.setEnabled.mockImplementationOnce(
      () =>
        new Promise<McpStatus>((resolve) => {
          answer = resolve;
        }),
    );
    // Polled while main opens its port: on, with no address yet.
    mcp.status.mockResolvedValue({ enabled: true, address: null, moved: false, apps: [CLAUDE] });
    await user.click(await dialog().findByRole("checkbox", { name: "Let AI apps connect" }));
    await waitFor(() => expect(dialog().getByRole("checkbox")).toHaveProperty("checked", true));
    expect(dialog().queryByRole("alert")).toBeNull();

    // No port could be had: main says it's on, with no address.
    await act(async () => {
      answer({ enabled: true, address: null, moved: false, apps: [CLAUDE] });
    });
    expect((await dialog().findByRole("alert")).textContent).toMatch(
      /couldn't start listening for AI apps, so nothing can connect/,
    );
    expect(dialog().queryByRole("region", { name: "Address for AI apps" })).toBeNull();
  });

  it("says nothing of it while any turning on is still being answered", async () => {
    const { dialog, mcp, user } = setUp({ enabled: false, address: null });
    const answers: ((status: McpStatus) => void)[] = [];
    mcp.setEnabled.mockImplementation(
      () =>
        new Promise<McpStatus>((resolve) => {
          answers.push(resolve);
        }),
    );
    const box = await dialog().findByRole("checkbox", { name: "Let AI apps connect" });
    // Clicked three times before main answers (the box follows its answer, so each asks for on):
    // polled meanwhile, on with no address yet.
    await user.click(box);
    await user.click(box);
    await user.click(box);
    expect(answers).toHaveLength(3);
    const opening = { enabled: true, address: null, moved: false, apps: [CLAUDE] };
    mcp.status.mockResolvedValue(opening);

    // The first two answered: the last is still under way, so nothing is said yet.
    await act(async () => {
      answers[0]?.(opening);
      answers[1]?.(opening);
    });
    expect(dialog().queryByRole("alert")).toBeNull();

    await act(async () => {
      answers[2]?.({ ...opening, address: ADDRESS });
    });
    expect(await waitFor(() => line(dialog).getByText(ADDRESS))).toBeTruthy();
    expect(dialog().queryByRole("alert")).toBeNull();
  });

  it("says nothing of it while AI apps is still starting at launch, and says it if no address comes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Opened while {appName} is still opening its port: on, with no address yet.
    const starting = { enabled: true, address: null, moved: false, apps: [CLAUDE] };
    const { dialog, mcp } = setUp(starting);
    await dialog().findByRole("checkbox", { name: "Let AI apps connect" });
    expect(dialog().queryByRole("alert")).toBeNull();

    // Started: the address shows, and nothing was said.
    mcp.status.mockResolvedValue({ ...starting, address: ADDRESS });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(line(dialog).getByText(ADDRESS)).toBeTruthy();
    expect(dialog().queryByRole("alert")).toBeNull();

    // No port could be had: two statuses in a row with no address, and it says so.
    mcp.status.mockResolvedValue(starting);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(dialog().queryByRole("alert")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect((await dialog().findByRole("alert")).textContent).toMatch(/nothing can connect/);
  });

  it("says beside the new address that it has changed, and that apps need it", async () => {
    const { dialog, mcp } = setUp({ moved: true });
    const shown = await waitFor(() => line(dialog));
    expect(shown.getByText(ADDRESS)).toBeTruthy();
    expect(
      shown.getByText(
        /address for AI apps has changed, as another program was using the old one: an app set up with the old address needs the new one/,
      ),
    ).toBeTruthy();
    // In place of the usual hint, and said once.
    expect(shown.queryByText(/check it uses this one/)).toBeNull();
    expect(dialog().getAllByText(/address for AI apps has changed/)).toHaveLength(1);
    await waitFor(() => expect(mcp.seenMoved).toHaveBeenCalled());
  });

  it("shows a new address as not yet copied", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { dialog, mcp, user } = setUp();
    await user.click(
      await waitFor(() => line(dialog).getByRole("button", { name: "Copy the address" })),
    );
    expect(line(dialog).getByRole("button", { name: "Copied" })).toBeTruthy();

    const moved = "http://127.0.0.1:52345/mcp";
    mcp.status.mockResolvedValue({ enabled: true, address: moved, moved: true, apps: [CLAUDE] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(line(dialog).getByText(moved)).toBeTruthy();
    expect(line(dialog).getByRole("button", { name: "Copy the address" })).toBeTruthy();
  });

  it("shows Claude Code's address as a value, and copying either address leaves the key's state alone", async () => {
    const { dialog, copyText, copySecret, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
    await user.click(dialog().getByRole("button", { name: "Add" }));
    const panel = within(await dialog().findByRole("region", { name: "“Claude Code” is added" }));
    expect(panel.getByText(ADDRESS)).toBeTruthy();

    await user.click(panel.getByRole("button", { name: "Copy the key" }));
    expect(copySecret).toHaveBeenCalledWith(KEY);
    await user.click(line(dialog).getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenLastCalledWith(ADDRESS);
    // The key's button still says it was copied, and when it's cleared.
    expect(panel.getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(panel.getByText(/cleared from the clipboard/)).toBeTruthy();

    await user.click(panel.getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenLastCalledWith(ADDRESS);
    expect(copySecret).toHaveBeenCalledTimes(1);
    expect(copyText).not.toHaveBeenCalledWith(KEY);
  });
});
