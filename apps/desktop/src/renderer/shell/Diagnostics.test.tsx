// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DIAGNOSTIC_COUNTS } from "../../shared/diagnostic-counts.js";
import type { Diagnostics } from "../../shared/diagnostics.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { countWords, type DiagnosticsWindowProps } from "./Diagnostics.js";
import { registerDiagnostics } from "./diagnostics-command.js";
import { createWindowDialogs, WindowDialogs } from "./window-dialogs.js";

afterEach(cleanup);

const SHOWN: Diagnostics = {
  installId: "5d0c1f6e-6a2b-4c3d-8e9f-0a1b2c3d4e5f",
  since: Date.UTC(2026, 10, 1),
  computer: {
    version: "0.3.0",
    channel: "beta",
    platform: "win32",
    arch: "x64",
    osVersion: "10.0.26300",
    memoryGb: 16,
    scale: 1.5,
    language: "en",
  },
  counts: [
    { field: "sites.started", name: "template", count: 3 },
    { field: "sites.exports", count: 1 },
    { field: "failures.export", name: "write-failed", count: 1 },
  ],
  timings: [
    { field: "startup", samples: 3, medianMs: 1100 },
    { field: "openSite", samples: 1, medianMs: 400 },
    { field: "export", samples: 0, medianMs: 0 },
    { field: "preview", samples: 0, medianMs: 0 },
  ],
};

function setUp() {
  const cleared: Diagnostics = {
    ...SHOWN,
    installId: "9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d",
    counts: [],
  };
  const api: DiagnosticsWindowProps["api"] = {
    getDiagnostics: vi.fn(async () => SHOWN),
    saveDiagnostics: vi.fn(async () => "saved" as const),
    openDiagnosticsFolder: vi.fn(async () => true),
    clearDiagnostics: vi.fn(async () => cleared),
  };
  const registry = createCommandRegistry({ mac: false });
  const windowDialogs = createWindowDialogs();
  registerDiagnostics({ commands: registry, windowDialogs }, api);
  render(
    <CommandRegistryProvider registry={registry}>
      <WindowDialogs registry={windowDialogs} />
    </CommandRegistryProvider>,
  );
  const open = async () => {
    act(() => registry.run(COMMAND_IDS.diagnostics));
    return within(await screen.findByRole("dialog", { name: "Diagnostics" }));
  };
  return { api, registry, open, user: userEvent.setup() };
}

describe("Help › Diagnostics… (5.41, BD-2)", () => {
  it("says why Clear… and Save Report… are off for the moment the counts are read (#2023)", async () => {
    const { api, open } = setUp();
    let read: () => void = () => undefined;
    vi.mocked(api.getDiagnostics).mockImplementation(
      () =>
        new Promise((done) => {
          read = () => done(SHOWN);
        }),
    );
    const dialog = await open();
    const why = (name: string) => describedText(dialog.getByRole("button", { name }));
    for (const name of ["Clear…", "Save Report…"]) {
      expect(dialog.getByRole("button", { name }).getAttribute("aria-disabled"), name).toBe("true");
      expect(why(name), name).toBe("Still reading the counts: wait a moment.");
    }
    await act(async () => read());
    for (const name of ["Clear…", "Save Report…"]) {
      expect(dialog.getByRole("button", { name }).getAttribute("aria-disabled"), name).toBe(
        "false",
      );
    }
  });

  it("says why Clear… is off while nothing is counted, and asks nothing (#1451)", async () => {
    const { api, open, user } = setUp();
    vi.mocked(api.getDiagnostics).mockResolvedValue(null);
    const dialog = await open();
    await dialog.findByText("There's nothing to show yet. Try again in a moment.");
    const clear = dialog.getByRole("button", { name: "Clear…" });
    expect(clear.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(clear.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Nothing to clear yet.",
    );
    // Save Report… too: there's nothing to save (#2023).
    const save = dialog.getByRole("button", { name: "Save Report…" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(save)).toBe("Nothing to save yet: try again in a moment.");
    await user.click(clear);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("has wording for every count the summary holds", () => {
    for (const field of DIAGNOSTIC_COUNTS) {
      const words = t(`diagnostics.field.${field}`);
      expect(words, field).not.toBe(`diagnostics.field.${field}`);
      expect(words.trim(), field).not.toBe("");
    }
    expect(countWords("sites.started", "template")).toBe("Sites started › A template");
  });

  it("reads the summary again when its command runs while it's open", async () => {
    const { api, open } = setUp();
    await open();
    await open();
    await vi.waitFor(() => expect(api.getDiagnostics).toHaveBeenCalledTimes(2));
  });

  it("never draws the last opening's summary when opened again, its read held (#2009)", async () => {
    const { api, open, user } = setUp();
    const first = await open();
    await first.findByText(SHOWN.installId);
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    vi.mocked(api.getDiagnostics).mockReturnValue(new Promise(() => undefined));
    // What each change to the page adds as it opens again, the first drawing included, even if a
    // later change in the same act takes it away.
    let seen = false;
    const watch = new MutationObserver((changes) => {
      for (const change of changes) {
        const added = [
          ...change.addedNodes,
          ...(change.type === "characterData" ? [change.target] : []),
        ];
        seen ||= added.some((node) => node.textContent?.includes(SHOWN.installId) === true);
      }
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    const again = await open();
    await act(async () => undefined);
    watch.disconnect();
    expect(seen).toBe(false);
    expect(again.queryByText(SHOWN.installId)).toBeNull();
    expect(again.getByRole("button", { name: "Clear…" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("is in the Help menu, and shows the summary in words, the install number and the computer", async () => {
    const { registry, open } = setUp();
    expect(registry.get(COMMAND_IDS.diagnostics)).toMatchObject({
      label: "Diagnostics…",
      menu: "help",
    });
    const dialog = await open();
    // Each name in the app's words, not as the summary stores it (#1447).
    expect(await dialog.findByText("Sites started › A template: 3")).toBeDefined();
    expect(
      dialog.getByText("Exports that failed › Its files couldn't be written: 1"),
    ).toBeDefined();
    // Its counts' box is padded: its text keeps clear of the edge and the focus outline (#1447).
    expect(dialog.getByRole("region", { name: t("diagnostics.counted") }).className).toContain(
      "p-3",
    );
    expect(dialog.getByText("Sites exported: 1")).toBeDefined();
    expect(dialog.getByText(SHOWN.installId)).toBeDefined();
    expect(dialog.getByText(/0\.3\.0 \(beta\) on Windows 10\.0\.26300, x64, 16 GB/)).toBeDefined();
    // The language by its name, as Site Settings names a site's, never its code (#1718).
    const computer = dialog.getByText(/0\.3\.0 \(beta\) on Windows/).textContent ?? "";
    expect(computer).toMatch(/, in English$/);
    expect(computer.split(" ").at(-1)).not.toMatch(/^[a-z]{2,3}(-[A-Za-z]+)?$/);
    expect(dialog.getByText("Starting Webforge: 1.1 s in the middle of 3 times")).toBeDefined();
    // Timed once is said so, never "in the middle of 1 times" (#1754).
    expect(dialog.getByText("Opening a site: 0.4 s, timed once")).toBeDefined();
    // Sections with nothing counted say so.
    expect(
      dialog.getAllByText(/^Nothing counted yet: it fills in as you use /).length,
    ).toBeGreaterThan(0);
  });

  it("saves the report, opens the folder, and clears only after asking", async () => {
    const { api, open, user } = setUp();
    const dialog = await open();
    await dialog.findByText("Sites exported: 1");

    await user.click(dialog.getByRole("button", { name: "Save Report…" }));
    expect(api.saveDiagnostics).toHaveBeenCalledOnce();
    expect(await dialog.findByText(/Report saved/)).toBeDefined();
    await user.click(dialog.getByRole("button", { name: "Open the Folder" }));
    expect(api.openDiagnosticsFolder).toHaveBeenCalledOnce();

    await user.click(dialog.getByRole("button", { name: "Clear…" }));
    const ask = within(await screen.findByRole("alertdialog", { name: "Clear the Diagnostics?" }));
    expect(api.clearDiagnostics).not.toHaveBeenCalled();
    await user.click(ask.getByRole("button", { name: "Clear" }));
    expect(api.clearDiagnostics).toHaveBeenCalledOnce();
    const after = within(screen.getByRole("dialog", { name: "Diagnostics" }));
    expect(await after.findByText("9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d")).toBeDefined();
    expect(after.queryByText("Sites exported: 1")).toBeNull();
  });

  it("says so when the counts couldn't be cleared, and goes on showing them (#3138)", async () => {
    const { api, open, user } = setUp();
    vi.mocked(api.clearDiagnostics).mockRejectedValueOnce(new Error("locked"));
    const dialog = await open();
    await dialog.findByText("Sites exported: 1");

    await user.click(dialog.getByRole("button", { name: "Clear…" }));
    const ask = within(await screen.findByRole("alertdialog"));
    await user.click(ask.getByRole("button", { name: "Clear" }));

    const after = within(screen.getByRole("dialog", { name: "Diagnostics" }));
    expect(await after.findByText(t("diagnostics.status.clear-failed"))).toBeDefined();
    expect(after.getByText("Sites exported: 1")).toBeDefined();
  });

  it("shows nothing of the last opening's Clear… when opened again, then the summary read (#2009)", async () => {
    const { api, open, user } = setUp();
    const cleared = "9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
    const first = await open();
    await first.findByText("Sites exported: 1");
    await user.click(first.getByRole("button", { name: "Clear…" }));
    const ask = within(await screen.findByRole("alertdialog", { name: "Clear the Diagnostics?" }));
    await user.click(ask.getByRole("button", { name: "Clear" }));
    await first.findByText(cleared);
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const read = Promise.withResolvers<Diagnostics | null>();
    vi.mocked(api.getDiagnostics).mockReturnValue(read.promise);
    const again = await open();
    expect(again.queryByText(cleared)).toBeNull();
    expect(again.queryByText(t("diagnostics.status.cleared"))).toBeNull();

    await act(async () => read.resolve(SHOWN));
    expect(again.getByText(SHOWN.installId)).toBeDefined();
    expect(again.queryByText(cleared)).toBeNull();
  });

  describe("an answer that comes after the dialog was closed says nothing in the next opening (#2528)", () => {
    type Dialog = ReturnType<typeof within>;

    /**
     * Opens it, starts an action with `start` (its answer held), closes it and opens it again,
     * then lets the answer come. Returns the new opening.
     */
    async function answeredAfterReopen(
      start: (dialog: Dialog, tools: ReturnType<typeof setUp>) => Promise<() => void>,
    ) {
      const tools = setUp();
      const first = await tools.open();
      await first.findByText("Sites exported: 1");
      const answer = await start(first, tools);
      await tools.user.keyboard("{Escape}");
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const again = await tools.open();
      await again.findByText("Sites exported: 1");
      await act(async () => answer());
      return { again, api: tools.api };
    }

    it("Save Report… (the report is still saved)", async () => {
      const { again, api } = await answeredAfterReopen(async (dialog, { api, user }) => {
        const saving = Promise.withResolvers<"saved">();
        vi.mocked(api.saveDiagnostics).mockReturnValueOnce(saving.promise);
        await user.click(dialog.getByRole("button", { name: "Save Report…" }));
        return () => saving.resolve("saved");
      });

      expect(api.saveDiagnostics).toHaveBeenCalledOnce();
      expect(again.getByRole("status").textContent).toBe("");
    });

    it("Open the Folder", async () => {
      const { again } = await answeredAfterReopen(async (dialog, { api, user }) => {
        const opening = Promise.withResolvers<boolean>();
        vi.mocked(api.openDiagnosticsFolder).mockReturnValueOnce(opening.promise);
        await user.click(dialog.getByRole("button", { name: "Open the Folder" }));
        return () => opening.resolve(false);
      });

      expect(again.getByRole("status").textContent).toBe("");
    });

    it("Clear… (the counts are still cleared, and the next opening shows what it read)", async () => {
      const cleared = "9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
      const { again, api } = await answeredAfterReopen(async (dialog, { api, user }) => {
        const clearing = Promise.withResolvers<Diagnostics>();
        vi.mocked(api.clearDiagnostics).mockReturnValueOnce(clearing.promise);
        await user.click(dialog.getByRole("button", { name: "Clear…" }));
        const ask = within(
          await screen.findByRole("alertdialog", { name: "Clear the Diagnostics?" }),
        );
        await user.click(ask.getByRole("button", { name: "Clear" }));
        return () => clearing.resolve({ ...SHOWN, installId: cleared, counts: [] });
      });

      expect(api.clearDiagnostics).toHaveBeenCalledOnce();
      expect(again.queryByText(cleared)).toBeNull();
      expect(again.getByText("Sites exported: 1")).toBeDefined();
      expect(again.getByRole("status").textContent).toBe("");
    });

    it("still says what an action answered in the opening it was asked in", async () => {
      const { open, user } = setUp();
      const dialog = await open();
      await dialog.findByText("Sites exported: 1");

      await user.click(dialog.getByRole("button", { name: "Save Report…" }));

      expect(await dialog.findByText(t("diagnostics.status.saved"))).toBeDefined();
    });
  });
});
