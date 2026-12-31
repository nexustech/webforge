// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { preferencesForTest } from "../testing/fixtures.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { type ReportProblemProps, registerReportProblem } from "./ReportProblem.js";
import { createWindowDialogs, WindowDialogs } from "./window-dialogs.js";

afterEach(cleanup);

const INFO = { version: "0.3.0", system: "Windows 10.0.26300 (x64)", mail: false };

function setUp(draft = "", info = INFO) {
  const api: ReportProblemProps["api"] = {
    getReportInfo: vi.fn(async () => info),
    openReport: vi.fn(async () => "opened" as const),
    captureWindow: vi.fn(async () => ({
      status: "captured" as const,
      preview: "data:image/jpeg;base64,AAAA",
    })),
    saveWindowCapture: vi.fn(async () => "saved" as const),
    discardWindowCapture: vi.fn(async () => null),
  };
  const copyText = vi.fn(async () => null);
  const preferences = preferencesForTest({ preferences: { reportDraft: draft } });
  const registry = createCommandRegistry({ mac: false });
  const windowDialogs = createWindowDialogs();
  registerReportProblem({ commands: registry, windowDialogs }, { api, copyText, preferences });
  render(
    <CommandRegistryProvider registry={registry}>
      <WindowDialogs registry={windowDialogs} />
    </CommandRegistryProvider>,
  );
  const open = async () => {
    act(() => registry.run(COMMAND_IDS.reportProblem));
    return within(await screen.findByRole("dialog", { name: "Report a Problem" }));
  };
  return { api, copyText, preferences, registry, windowDialogs, open, user: userEvent.setup() };
}

describe("Help › Report a Problem (5.23, OL-10)", () => {
  it("is in the Help menu, and shows what's sent with the message before anything leaves", async () => {
    const { registry, open } = setUp();
    expect(registry.get(COMMAND_IDS.reportProblem)).toMatchObject({
      label: "Report a Problem…",
      menu: "help",
    });
    const dialog = await open();
    expect(
      await dialog.findByText(/Sent with it: .* 0\.3\.0 on Windows 10\.0\.26300 \(x64\)/),
    ).toBeDefined();
    // A GitHub issue is public: said before anything is sent.
    expect(dialog.getByText(/A GitHub issue is public/)).toBeDefined();
    // Nothing to send yet; no email until the beta has an address.
    expect(
      dialog.getByRole("button", { name: "Open a GitHub Issue" }).getAttribute("aria-disabled"),
    ).toBe("true");
    expect(dialog.queryByRole("button", { name: "Write an Email" })).toBeNull();
  });

  it("says why its buttons are off while the message is empty, and goes once it isn't (#1451)", async () => {
    const { api, copyText, open, user } = setUp("", { ...INFO, mail: true });
    const dialog = await open();
    await dialog.findByText(/Sent with it/);
    // Clear has nothing to clear; the rest have nothing to send yet (#1797).
    const writeFirst = "Nothing written yet: say what happened first.";
    const whyOf: Record<string, string> = {
      "Clear Message": "Nothing to clear.",
      "Copy My Message": writeFirst,
      "Write an Email": writeFirst,
      "Open a GitHub Issue": writeFirst,
    };
    const names = Object.keys(whyOf);
    const reason = (name: string) => {
      const button = dialog.getByRole("button", { name });
      return document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;
    };
    for (const name of names) {
      const button = dialog.getByRole("button", { name });
      expect(button.getAttribute("aria-disabled"), name).toBe("true");
      expect(reason(name), name).toBe(whyOf[name]);
      // Reachable, so the keyboard hears why; a click does nothing.
      await user.click(button);
    }
    expect(api.openReport).not.toHaveBeenCalled();
    expect(copyText).not.toHaveBeenCalled();

    await user.type(dialog.getByRole("textbox", { name: "What happened?" }), "It froze");
    for (const name of names) {
      const button = dialog.getByRole("button", { name });
      expect(button.getAttribute("aria-disabled"), name).toBe("false");
      expect(button.hasAttribute("aria-describedby"), name).toBe(false);
    }
  });

  it("says Copy is off while the version and system are read, the empty message's reason first (#2023)", async () => {
    const { api, open, user } = setUp("");
    let arrive: (info: typeof INFO) => void = () => undefined;
    vi.mocked(api.getReportInfo).mockImplementation(
      () =>
        new Promise((done) => {
          arrive = done;
        }),
    );
    const dialog = await open();
    const copy = dialog.getByRole("button", { name: "Copy My Message" });
    const why = () => describedText(copy);
    // Empty: what to do first, whatever is still being read.
    expect(why()).toBe("Nothing written yet: say what happened first.");
    // Written: it waits for what's sent with the message, and says so.
    await user.type(dialog.getByRole("textbox", { name: "What happened?" }), "It froze");
    expect(copy.getAttribute("aria-disabled")).toBe("true");
    expect(why()).toBe("Still reading your version and system: wait a moment.");
    await act(async () => arrive(INFO));
    expect(copy.getAttribute("aria-disabled")).toBe("false");
    expect(why()).toBe("");
  });

  it("keeps the space of what's sent with the message while it's read, so nothing below moves (#2009)", async () => {
    const { api, open } = setUp("");
    const read = Promise.withResolvers<typeof INFO>();
    vi.mocked(api.getReportInfo).mockReturnValue(read.promise);
    const dialog = await open();
    // The line before the note that an issue is public.
    const line = () => dialog.getByText(t("help.report.public")).previousElementSibling;
    expect(line()?.className).toContain("invisible");
    expect(line()?.getAttribute("aria-hidden")).toBe("true");
    await act(async () => read.resolve(INFO));
    expect(line()?.textContent).toContain(INFO.version);
    expect(line()?.className).not.toContain("invisible");
  });

  it("copies the message alone when the version and system can't be read, never waiting for good (#2023)", async () => {
    const { api, copyText, open, user } = setUp("It froze");
    vi.mocked(api.getReportInfo).mockRejectedValue(new Error("No details"));
    const dialog = await open();
    const copy = dialog.getByRole("button", { name: "Copy My Message" });
    await vi.waitFor(() => expect(copy.getAttribute("aria-disabled")).toBe("false"));
    expect(describedText(copy)).toBe("");
    // Nothing said to be sent with it, as nothing is.
    expect(dialog.queryByText(/Sent with it/)).toBeNull();
    await user.click(copy);
    expect(copyText).toHaveBeenCalledWith("It froze");
    // And says so: not "with the version and system".
    expect(
      await dialog.findByText(
        "Copied. Your version and system couldn't be read, so they aren't in it.",
      ),
    ).toBeDefined();
  });

  it("keeps the message until it's cleared, opens it as an issue, and copies it", async () => {
    const { api, copyText, preferences, open, user } = setUp("Left from last time");
    const dialog = await open();
    const message = dialog.getByRole("textbox", { name: "What happened?" });
    expect((message as HTMLTextAreaElement).value).toBe("Left from last time");

    await user.clear(message);
    await user.type(message, "The menu froze");
    await user.click(dialog.getByRole("button", { name: "Open a GitHub Issue" }));
    expect(api.openReport).toHaveBeenCalledWith("issue", "The menu froze");
    expect(await dialog.findByText(/The form opened in your browser/)).toBeDefined();
    // Kept as soon as it's sent: it survives a restart until cleared.
    expect(preferences.getState().preferences.reportDraft).toBe("The menu froze");

    await user.click(dialog.getByRole("button", { name: "Copy My Message" }));
    expect(copyText).toHaveBeenCalledWith(expect.stringMatching(/^The menu froze\n\n.*0\.3\.0/));

    await user.click(dialog.getByRole("button", { name: "Clear Message" }));
    expect(preferences.getState().preferences.reportDraft).toBe("");
  });

  it("says so when the message couldn't be copied (#3138)", async () => {
    const { copyText, open, user } = setUp("The menu froze");
    copyText.mockRejectedValueOnce(new Error("busy"));
    const dialog = await open();
    await dialog.findByText(/Sent with it/);

    await user.click(dialog.getByRole("button", { name: "Copy My Message" }));

    expect(await dialog.findByText(t("help.report.status.copy-failed"))).toBeDefined();
    expect(dialog.queryByText(t("help.report.status.copied"))).toBeNull();
  });

  it("takes a screenshot only when asked, shows it, saves it, and forgets it on close", async () => {
    const { api, open, user } = setUp("It froze");
    const dialog = await open();
    expect(api.captureWindow).not.toHaveBeenCalled();

    await user.click(dialog.getByRole("button", { name: "Take a Screenshot of This Window" }));
    const shown = await screen.findByRole("img", { name: /screenshot of the/i });
    expect(shown.getAttribute("src")).toBe("data:image/jpeg;base64,AAAA");
    const reopened = within(screen.getByRole("dialog", { name: "Report a Problem" }));
    await user.click(reopened.getByRole("button", { name: "Save Screenshot…" }));
    expect(api.saveWindowCapture).toHaveBeenCalledOnce();
    expect(await reopened.findByText("Screenshot saved.")).toBeDefined();

    await user.keyboard("{Escape}");
    expect(api.discardWindowCapture).toHaveBeenCalled();
  });

  it("says when the message was cut short to fit, and to paste the rest", async () => {
    const { api, open, user } = setUp("A very long message");
    vi.mocked(api.openReport).mockResolvedValueOnce("cut");
    const dialog = await open();
    await user.click(dialog.getByRole("button", { name: "Open a GitHub Issue" }));
    expect(await dialog.findByText(/was cut short\. Click Copy My Message/)).toBeDefined();
  });

  it("offers email once the beta has an address", async () => {
    const { api, open, user } = setUp("Hello", { ...INFO, mail: true });
    const dialog = await open();
    await user.click(await dialog.findByRole("button", { name: "Write an Email" }));
    expect(api.openReport).toHaveBeenCalledWith("mail", "Hello");
  });

  describe("an answer that comes after the dialog was closed says nothing in the next opening (#2528)", () => {
    type Dialog = ReturnType<typeof within>;

    /**
     * Opens it with a message, starts an action with `start` (its answer held), closes it and
     * opens it again, then lets the answer come. Returns the new opening.
     */
    async function answeredAfterReopen(
      start: (dialog: Dialog, tools: ReturnType<typeof setUp>) => Promise<() => void>,
    ) {
      const tools = setUp("It froze");
      const first = await tools.open();
      await first.findByText(/0\.3\.0/);
      const answer = await start(first, tools);
      await tools.user.keyboard("{Escape}");
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const again = await tools.open();
      await again.findByText(/0\.3\.0/);
      await act(async () => answer());
      return { again, ...tools };
    }

    it("Copy My Message (the message is still copied)", async () => {
      const { again, copyText } = await answeredAfterReopen(async (dialog, { copyText, user }) => {
        const copying = Promise.withResolvers<null>();
        copyText.mockReturnValueOnce(copying.promise);
        await user.click(dialog.getByRole("button", { name: "Copy My Message" }));
        return () => copying.resolve(null);
      });

      expect(copyText).toHaveBeenCalledOnce();
      expect(again.getByRole("status").textContent).toBe("");
    });

    it("Open a GitHub Issue (the form still opens)", async () => {
      const { again, api } = await answeredAfterReopen(async (dialog, { api, user }) => {
        const opening = Promise.withResolvers<"opened">();
        vi.mocked(api.openReport).mockReturnValueOnce(opening.promise);
        await user.click(dialog.getByRole("button", { name: "Open a GitHub Issue" }));
        return () => opening.resolve("opened");
      });

      expect(api.openReport).toHaveBeenCalledOnce();
      expect(again.getByRole("status").textContent).toBe("");
    });

    it("Save Screenshot… (the screenshot is still saved where it was asked to be)", async () => {
      const { again, api } = await answeredAfterReopen(async (dialog, { api, user }) => {
        await user.click(dialog.getByRole("button", { name: "Take a Screenshot of This Window" }));
        await screen.findByRole("img", { name: /screenshot of the/i });
        const saving = Promise.withResolvers<"saved">();
        vi.mocked(api.saveWindowCapture).mockReturnValueOnce(saving.promise);
        const shown = within(screen.getByRole("dialog", { name: "Report a Problem" }));
        await user.click(shown.getByRole("button", { name: "Save Screenshot…" }));
        return () => saving.resolve("saved");
      });

      expect(api.saveWindowCapture).toHaveBeenCalledOnce();
      expect(again.getByRole("status").textContent).toBe("");
    });
  });

  describe("a screenshot that comes while the dialog is hidden for it (#2581)", () => {
    /** Opens it and takes a screenshot whose capture is held: what lets it come. */
    async function capturing() {
      const tools = setUp("It froze");
      const dialog = await tools.open();
      await dialog.findByText(/0\.3\.0/);
      const capture = Promise.withResolvers<{ status: "captured"; preview: string }>();
      vi.mocked(tools.api.captureWindow).mockReturnValueOnce(capture.promise);
      await tools.user.click(
        dialog.getByRole("button", { name: "Take a Screenshot of This Window" }),
      );
      await vi.waitFor(() => expect(tools.api.captureWindow).toHaveBeenCalledOnce());
      const come = () =>
        act(async () =>
          capture.resolve({ status: "captured", preview: "data:image/jpeg;base64,BBBB" }),
        );
      return { ...tools, come };
    }

    it("shows it, and says so, in the opening its command made meanwhile", async () => {
      const { registry, come } = await capturing();
      act(() => registry.run(COMMAND_IDS.reportProblem));
      await come();

      const shown = within(await screen.findByRole("dialog", { name: "Report a Problem" }));
      expect(shown.getByRole("img", { name: /screenshot of the/i }).getAttribute("src")).toBe(
        "data:image/jpeg;base64,BBBB",
      );
      expect(shown.getByRole("status").textContent).not.toBe("");
    });

    it("shows nothing of it once the dialog has closed, and lets main's copy go", async () => {
      const { api, windowDialogs, open, come } = await capturing();
      act(() =>
        windowDialogs
          .list()
          .find((dialog) => dialog.id === "reportProblem")
          ?.close(),
      );
      vi.mocked(api.discardWindowCapture).mockClear();
      await come();
      expect(api.discardWindowCapture).toHaveBeenCalledOnce();

      const again = await open();
      expect(again.queryByRole("img", { name: /screenshot of the/i })).toBeNull();
    });
  });
});
