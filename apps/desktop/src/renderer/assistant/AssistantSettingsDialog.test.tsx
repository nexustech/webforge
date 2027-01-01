// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describedText } from "@webforge/test-utils";
import { type ComponentType, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import {
  createFakeAssistant,
  FAKE_STATUS,
  NEWER_VERSION_STATUS,
  serverStatus,
} from "../testing/fake-assistant.js";
import { AssistantSettingsDialog } from "./AssistantSettingsDialog.js";
import { registerAssistantSettings } from "./register-assistant-settings.js";

afterEach(cleanup);

/** One opening of the dialog, the same for each render of it. */
const OPENING = {};

function shown(status = FAKE_STATUS) {
  const api = createFakeAssistant({ status });
  const enable = vi.spyOn(api, "setEnabled");
  const update = vi.spyOn(api, "update");
  render(<AssistantSettingsDialog opened={OPENING} onOpenChange={vi.fn()} api={api} />);
  const dialog = within(screen.getByRole("dialog", { name: "Assistant" }));
  return { api, enable, update, dialog, user: userEvent.setup({ delay: null }) };
}

describe("the assistant's settings (6.9c, AIA-6, AIA-8)", () => {
  it("turns it on only through the consent, naming who receives what", async () => {
    const { dialog, enable, user } = shown({
      ...FAKE_STATUS,
      enabled: false,
      consentVersion: null,
    });

    await user.click(await dialog.findByRole("button", { name: "Turn On…" }));
    const consent = within(screen.getByRole("dialog", { name: "Turn On the Assistant?" }));
    expect(consent.getByText("OpenRouter and Example AI receive it.")).toBeDefined();
    expect(enable).not.toHaveBeenCalled();

    await user.click(consent.getByRole("button", { name: "Turn On" }));
    expect(enable).toHaveBeenCalledWith(true, ASSISTANT_CONSENT_VERSION);
    expect(await dialog.findByText("The assistant is on")).toBeDefined();
  });

  it("asks for another provider where a newer version's was chosen, and can't be turned on (6.37a)", async () => {
    const { dialog, enable, user } = shown(NEWER_VERSION_STATUS);
    expect(
      await dialog.findByText(
        "The provider chosen before needs a newer version of Webforge. Choose another to use the assistant here.",
      ),
    ).toBeDefined();
    for (const radio of dialog.getAllByRole<HTMLInputElement>("radio")) {
      expect(radio.checked).toBe(false);
    }
    // No model list to read, and nothing to agree to.
    expect(dialog.queryByRole("heading", { name: "Model" })).toBeNull();
    const turnOn = dialog.getByRole("button", { name: "Turn On…" });
    expect(describedText(turnOn)).toBe("No provider to use yet: choose where requests go first.");
    await user.click(turnOn);
    expect(screen.queryByRole("dialog", { name: "Turn On the Assistant?" })).toBeNull();
    expect(enable).not.toHaveBeenCalled();
  });

  it("turns it off at once", async () => {
    const { dialog, enable, user } = shown();

    await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
    expect(enable).toHaveBeenCalledWith(false, ASSISTANT_CONSENT_VERSION);
    expect(await dialog.findByText("The assistant is off")).toBeDefined();
    // The keyboard stays where it was, on the button that turns it on again.
    expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Turn On…" }));
  });

  describe("a Turn Off main couldn't finish (#2696)", () => {
    const KEPT =
      "Webforge couldn't delete one of the assistant's keys from this computer. Click Delete Key to try again.";
    const UNKNOWN =
      "Webforge couldn't check that the assistant's keys were deleted from this computer. Click Delete Key to try again.";
    const NOT_OFF = "Webforge couldn't turn the assistant off. Try again.";
    /** Off, with a key it couldn't delete, as main's status says (#2755). */
    const KEY_LEFT = { ...FAKE_STATUS, enabled: false, consentVersion: null, keyNotDeleted: true };
    /** Main turned it off, told the window, then couldn't delete a key (`changedAfter`). */
    const offButKeyKept = (api: ReturnType<typeof createFakeAssistant>) => {
      vi.spyOn(api, "setEnabled").mockImplementationOnce(async () => {
        api.emit({ type: "status", status: KEY_LEFT });
        // What a later opening reads.
        vi.spyOn(api, "status").mockResolvedValue(KEY_LEFT);
        throw new Error("keychain");
      });
    };

    it("says a key it couldn't delete stays on this computer, and Delete Key tries again", async () => {
      const { api, dialog, enable, user } = shown();
      offButKeyKept(api);
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));

      expect((await dialog.findByRole("alert")).textContent).toBe(KEPT);
      expect(dialog.getByText("The assistant is off")).toBeDefined();
      enable.mockClear();
      const deleteLeft = vi.spyOn(api, "deleteKeysLeft");
      await user.click(dialog.getByRole("button", { name: "Delete Key" }));
      // Only what was left: turning off again would delete a key saved since.
      expect(deleteLeft).toHaveBeenCalledOnce();
      expect(enable).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(dialog.queryByRole("alert")).toBeNull());
      expect(dialog.queryByRole("button", { name: "Delete Key" })).toBeNull();
    });

    it("says so whichever comes first, main's status or its failure", async () => {
      const { api, dialog, user } = shown();
      const turningOff = Promise.withResolvers<typeof FAKE_STATUS>();
      vi.spyOn(api, "setEnabled").mockReturnValueOnce(turningOff.promise);
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));

      await act(async () => turningOff.reject(new Error("keychain")));
      expect((await dialog.findByRole("alert")).textContent).toBe(NOT_OFF);
      act(() => api.emit({ type: "status", status: KEY_LEFT }));
      expect(dialog.getByRole("alert").textContent).toBe(KEPT);
    });

    it("says it couldn't turn off while it's still on, and Turn Off tries again", async () => {
      const { api, dialog, user } = shown();
      vi.spyOn(api, "setEnabled").mockRejectedValueOnce(new Error("disk"));
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));

      expect((await dialog.findByRole("alert")).textContent).toBe(NOT_OFF);
      expect(dialog.getByText("The assistant is on")).toBeDefined();
      expect(dialog.queryByRole("button", { name: "Delete Key" })).toBeNull();
      await user.click(dialog.getByRole("button", { name: "Turn Off" }));
      expect(await dialog.findByText("The assistant is off")).toBeDefined();
      expect(dialog.queryByRole("alert")).toBeNull();
    });

    it("says a second failure again, taking the first away as it's asked", async () => {
      const { api, dialog, user } = shown();
      const again = Promise.withResolvers<typeof FAKE_STATUS>();
      vi.spyOn(api, "setEnabled")
        .mockRejectedValueOnce(new Error("disk"))
        .mockReturnValueOnce(again.promise);
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
      expect((await dialog.findByRole("alert")).textContent).toBe(NOT_OFF);

      await user.click(dialog.getByRole("button", { name: "Turn Off" }));
      expect(dialog.queryByRole("alert")).toBeNull();
      await act(async () => again.reject(new Error("disk")));
      expect(dialog.getByRole("alert").textContent).toBe(NOT_OFF);
    });

    it("doesn't say an earlier Turn Off's failure once a later one has turned it off", async () => {
      const { api, dialog, user } = shown();
      const first = Promise.withResolvers<typeof FAKE_STATUS>();
      const turnOff = api.setEnabled.bind(api);
      vi.spyOn(api, "setEnabled")
        .mockReturnValueOnce(first.promise)
        .mockImplementationOnce((enabled, version) => turnOff(enabled, version));
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
      await user.click(dialog.getByRole("button", { name: "Turn Off" }));
      expect(await dialog.findByText("The assistant is off")).toBeDefined();

      await act(async () => first.reject(new Error("disk")));
      expect(dialog.queryByRole("alert")).toBeNull();
    });

    it("doesn't say a key was kept when a change of where requests go turns it off", async () => {
      const { api, dialog, update, user } = shown();
      vi.spyOn(api, "setEnabled").mockRejectedValueOnce(new Error("disk"));
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
      expect((await dialog.findByRole("alert")).textContent).toBe(NOT_OFF);

      // The consent doesn't cover a model on this computer, so main says the assistant is off:
      // that isn't Turn Off's, and no key was kept by it.
      const ollama = {
        kind: "ollama",
        baseUrl: "http://localhost:11434/v1",
        onLocalNetwork: true,
      } as const;
      update.mockImplementationOnce(async () => {
        const moved = {
          ...FAKE_STATUS,
          enabled: false,
          provider: ollama,
          reach: "this-computer" as const,
        };
        api.emit({ type: "status", status: moved });
        return moved;
      });
      await user.click(dialog.getByRole("radio", { name: /Ollama on this computer/ }));
      expect(await dialog.findByText("The assistant is off")).toBeDefined();
      expect(dialog.queryByRole("alert")).toBeNull();
      expect(dialog.queryByRole("button", { name: "Delete Key" })).toBeNull();
    });

    it("says nothing of it once the assistant is on again", async () => {
      const { api, dialog, user } = shown();
      offButKeyKept(api);
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
      expect((await dialog.findByRole("alert")).textContent).toBe(KEPT);

      // Turned on in the panel: not "couldn't turn off", which would be news of nothing.
      act(() => api.emit({ type: "status", status: FAKE_STATUS }));
      expect(dialog.getByText("The assistant is on")).toBeDefined();
      expect(dialog.queryByRole("alert")).toBeNull();
    });

    it("says a key is left as Settings opens, whatever else is changed, until it's deleted (#2755)", async () => {
      const { api, dialog, update, user } = shown(KEY_LEFT);
      expect((await dialog.findByRole("alert")).textContent).toBe(KEPT);
      const ollama = {
        kind: "ollama",
        baseUrl: "http://localhost:11434/v1",
        onLocalNetwork: true,
      } as const;
      update.mockResolvedValueOnce({ ...KEY_LEFT, provider: ollama, model: null });
      await user.click(dialog.getByRole("radio", { name: /Ollama on this computer/ }));
      await dialog.findByRole("option", { name: "Choose a model" });
      expect(dialog.getByRole("alert").textContent).toBe(KEPT);

      // Away while it's tried, back when it fails again, gone once it's deleted.
      const again = Promise.withResolvers<typeof FAKE_STATUS>();
      vi.spyOn(api, "deleteKeysLeft").mockReturnValueOnce(again.promise);
      await user.click(dialog.getByRole("button", { name: "Delete Key" }));
      expect(dialog.queryByRole("alert")).toBeNull();
      await act(async () => again.reject(new Error("keychain")));
      expect(dialog.getByRole("alert").textContent).toBe(KEPT);
      await user.click(dialog.getByRole("button", { name: "Delete Key" }));
      await vi.waitFor(() => expect(dialog.queryByRole("alert")).toBeNull());
    });

    it("says it couldn't check, when Turn Off fails and the status names no key left (#2755)", async () => {
      const { api, dialog, user } = shown();
      const off = { ...FAKE_STATUS, enabled: false, consentVersion: null };
      vi.spyOn(api, "setEnabled").mockImplementationOnce(async () => {
        api.emit({ type: "status", status: off });
        throw new Error("busy");
      });
      await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
      expect((await dialog.findByRole("alert")).textContent).toBe(UNKNOWN);
      expect(dialog.getByText("The assistant is off")).toBeDefined();

      await user.click(dialog.getByRole("button", { name: "Delete Key" }));
      await vi.waitFor(() => expect(dialog.queryByRole("alert")).toBeNull());
    });

    it("says it couldn't check, when Delete Key fails and the status names no key left (#2755)", async () => {
      const { api, dialog, user } = shown(KEY_LEFT);
      vi.spyOn(api, "deleteKeysLeft").mockImplementationOnce(async () => {
        api.emit({ type: "status", status: { ...KEY_LEFT, keyNotDeleted: false } });
        throw new Error("busy");
      });
      await user.click(await dialog.findByRole("button", { name: "Delete Key" }));
      await vi.waitFor(() => expect(dialog.getByRole("alert").textContent).toBe(UNKNOWN));
      expect(dialog.getByRole("button", { name: "Delete Key" })).toBeDefined();
    });

    it("says an earlier provider's key is left with the assistant on (#2755)", async () => {
      const { dialog } = shown({ ...FAKE_STATUS, keyNotDeleted: true });
      expect((await dialog.findByRole("alert")).textContent).toBe(KEPT);
      expect(dialog.getByText("The assistant is on")).toBeDefined();
    });

    it("says it again in the next opening, where main says the key is still here (#2755)", async () => {
      const api = createFakeAssistant();
      offButKeyKept(api);
      const { rerender } = render(
        <AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />,
      );
      const user = userEvent.setup({ delay: null });
      await user.click(await screen.findByRole("button", { name: "Turn Off" }));
      expect((await screen.findByRole("alert")).textContent).toBe(KEPT);

      rerender(<AssistantSettingsDialog opened={null} onOpenChange={vi.fn()} api={api} />);
      rerender(<AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />);
      expect(await screen.findByText("The assistant is off")).toBeDefined();
      expect(screen.getByRole("alert").textContent).toBe(KEPT);
    });
  });

  describe("a Turn On or a limit main couldn't do (#2754)", () => {
    const NOT_ON = "Webforge couldn't turn the assistant on. Try again.";
    const NOT_SET = "Webforge couldn't set the limit. Try again.";
    const OFF = { ...FAKE_STATUS, enabled: false, consentVersion: null };
    type User = ReturnType<typeof userEvent.setup>;

    async function turnOn(user: User) {
      await user.click(await screen.findByRole("button", { name: "Turn On…" }));
      const consent = within(screen.getByRole("dialog", { name: "Turn On the Assistant?" }));
      await user.click(consent.getByRole("button", { name: "Turn On" }));
    }
    const limitField = () =>
      screen.findByRole<HTMLInputElement>("spinbutton", { name: "Limit in US dollars" });
    async function setLimit(user: User, usd: string) {
      await user.type(await limitField(), usd);
      await user.click(screen.getByRole("button", { name: "Set Limit" }));
    }

    it("says it couldn't turn on, and Turn On… tries again", async () => {
      const { enable, dialog, user } = shown(OFF);
      enable.mockRejectedValueOnce(new Error("disk"));
      await turnOn(user);
      expect((await dialog.findByRole("alert")).textContent).toBe(NOT_ON);
      expect(dialog.getByText("The assistant is off")).toBeDefined();

      await turnOn(user);
      expect(await dialog.findByText("The assistant is on")).toBeDefined();
      expect(dialog.queryByRole("alert")).toBeNull();
    });

    it("says it couldn't set the limit, and keeps what was typed to try again", async () => {
      const { update, dialog, user } = shown();
      update.mockRejectedValueOnce(new Error("disk"));
      await setLimit(user, "12");
      expect((await dialog.findByRole("alert")).textContent).toBe(NOT_SET);
      expect((await limitField()).value).toBe("12");

      await user.click(dialog.getByRole("button", { name: "Set Limit" }));
      expect(await dialog.findByText("This month: $0.00 of $12.00")).toBeDefined();
      expect(dialog.queryByRole("alert")).toBeNull();
      expect((await limitField()).value).toBe("");
    });

    it("keeps another limit typed while the first is being set", async () => {
      const { update, user } = shown();
      const setting = Promise.withResolvers<typeof FAKE_STATUS>();
      update.mockReturnValueOnce(setting.promise);
      await setLimit(user, "12");
      await user.type(await limitField(), "5");
      await act(async () => setting.resolve(FAKE_STATUS));
      expect((await limitField()).value).toBe("125");
    });

    it("says nothing in the next opening of a failure that comes after a close, nor keeps a limit typed", async () => {
      const api = createFakeAssistant({ status: OFF });
      const [on, limit] = [
        Promise.withResolvers<typeof FAKE_STATUS>(),
        Promise.withResolvers<typeof FAKE_STATUS>(),
      ];
      vi.spyOn(api, "setEnabled").mockReturnValueOnce(on.promise);
      vi.spyOn(api, "update").mockReturnValueOnce(limit.promise);
      const { rerender } = render(
        <AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />,
      );
      const user = userEvent.setup({ delay: null });
      await turnOn(user);
      await setLimit(user, "12");
      rerender(<AssistantSettingsDialog opened={null} onOpenChange={vi.fn()} api={api} />);
      rerender(<AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />);
      expect((await limitField()).value).toBe("");

      await act(async () => {
        on.reject(new Error("disk"));
        limit.reject(new Error("disk"));
      });
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it("sets the monthly limit between $1 and $1,000", async () => {
    const { dialog, update, user } = shown();
    const field = await dialog.findByRole("spinbutton", { name: "Limit in US dollars" });
    const set = dialog.getByRole("button", { name: "Set Limit" });

    // Off, saying why to the keyboard too, and Enter doesn't set it (#1677).
    expect(set.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(set)).toBe("Not a limit that can be set: type one between $1 and $1,000.");
    await user.type(field, "0{Enter}");
    await user.click(set);
    expect(update).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, "12");
    expect(set.getAttribute("aria-disabled")).toBe("false");
    expect(describedText(set)).toBe("");
    await user.click(set);
    expect(update).toHaveBeenCalledWith({ monthlyLimitUsd: 12 });
    expect(await dialog.findByText("This month: $0.00 of $12.00")).toBeDefined();
  });

  it("says the status couldn't be read, not Loading for good (#2009)", async () => {
    const api = createFakeAssistant();
    vi.spyOn(api, "status").mockRejectedValue(new Error("gone"));
    render(<AssistantSettingsDialog opened={OPENING} onOpenChange={vi.fn()} api={api} />);
    const dialog = within(screen.getByRole("dialog", { name: "Assistant" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "The assistant's settings couldn't be read. Close this window and open it again.",
    );
    expect(dialog.queryByText("Loading…")).toBeNull();
  });

  it("keeps a status an event said over a read that fails after it (#2009)", async () => {
    const api = createFakeAssistant();
    const read = Promise.withResolvers<never>();
    vi.spyOn(api, "status").mockReturnValue(read.promise);
    render(<AssistantSettingsDialog opened={OPENING} onOpenChange={vi.fn()} api={api} />);
    const dialog = within(screen.getByRole("dialog", { name: "Assistant" }));
    act(() => api.emit({ type: "status", status: { ...FAKE_STATUS, enabled: false } }));
    read.reject(new Error("gone"));
    expect(await dialog.findByText("The assistant is off")).toBeDefined();
    await act(async () => undefined);
    expect(dialog.queryByRole("alert")).toBeNull();
  });

  it("shows the status as it is now when opened again (#1005 review)", async () => {
    const api = createFakeAssistant();
    const { rerender } = render(
      <AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />,
    );
    expect(await screen.findByText("The assistant is on")).toBeDefined();

    rerender(<AssistantSettingsDialog opened={null} onOpenChange={vi.fn()} api={api} />);
    // Changed elsewhere while it's closed (the panel, another window).
    await api.setEnabled(false, ASSISTANT_CONSENT_VERSION);
    rerender(<AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />);

    expect(await screen.findByText("The assistant is off")).toBeDefined();
    expect(screen.queryByText("The assistant is on")).toBeNull();
  });

  it("says nothing in the next opening of an action answered after a close (#2528)", async () => {
    const api = createFakeAssistant();
    const turningOff = Promise.withResolvers<typeof FAKE_STATUS>();
    vi.spyOn(api, "setEnabled").mockReturnValueOnce(turningOff.promise);
    const { rerender } = render(
      <AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Turn Off" }));
    rerender(<AssistantSettingsDialog opened={null} onOpenChange={vi.fn()} api={api} />);
    rerender(<AssistantSettingsDialog opened={{}} onOpenChange={vi.fn()} api={api} />);
    expect(await screen.findByText("The assistant is on")).toBeDefined();

    // Main turned it off, as asked; the new opening heard nothing of it, and keeps what it read.
    await act(async () => turningOff.resolve({ ...FAKE_STATUS, enabled: false }));

    expect(screen.getByText("The assistant is on")).toBeDefined();
    expect(screen.queryByText("The assistant is off")).toBeNull();
  });

  it("reads the status and shows its own action's answer in StrictMode's double draw (#2528)", async () => {
    const api = createFakeAssistant();
    render(
      <StrictMode>
        <AssistantSettingsDialog opened={OPENING} onOpenChange={vi.fn()} api={api} />
      </StrictMode>,
    );
    const user = userEvent.setup({ delay: null });
    expect(await screen.findByText("The assistant is on")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Turn Off" }));

    expect(await screen.findByText("The assistant is off")).toBeDefined();
  });

  describe("a key refused as another provider is chosen now (#3135)", () => {
    const CHANGED = /^The provider changed before this key was saved/;
    const A = serverStatus("a.example.com", { enabled: true });
    const B = serverStatus("b.example.com", { enabled: true });

    it.each([
      ["the change", true],
      ["the answer", false],
    ])("says so whether %s is heard first", async (_, changeFirst) => {
      const { api, dialog, user } = shown(A);
      const save = Promise.withResolvers<Awaited<ReturnType<typeof api.setKey>>>();
      vi.spyOn(api, "setKey").mockReturnValueOnce(save.promise);
      await user.type(
        await dialog.findByLabelText("A new key for this server"),
        "sample-key{Enter}",
      );
      const steps = [
        async () => api.emit({ type: "status", status: B }),
        async () => save.resolve({ status: "provider-changed" }),
      ];
      for (const step of changeFirst ? steps : steps.reverse()) await act(step);
      expect((await dialog.findByText(CHANGED)).getAttribute("role")).toBe("alert");
      // The server's form is the new one's, with the key typed for the other not in it.
      expect(dialog.getByLabelText("A new key for this server")).toHaveProperty("value", "");
    });

    it("says so of an OpenRouter key once OpenRouter isn't chosen any more", async () => {
      const { api, dialog, user } = shown({
        ...FAKE_STATUS,
        provider: { kind: "openrouter", signedIn: false },
      });
      const save = Promise.withResolvers<Awaited<ReturnType<typeof api.setKey>>>();
      vi.spyOn(api, "setKey").mockReturnValueOnce(save.promise);
      await user.click(await dialog.findByText("Advanced"));
      await user.type(
        dialog.getByLabelText("An OpenRouter key, instead of signing in"),
        "sample-key{Enter}",
      );
      await act(async () => api.emit({ type: "status", status: B }));
      await act(async () => save.resolve({ status: "provider-changed" }));
      expect(await dialog.findByText(CHANGED)).toBeDefined();
    });

    it("says nothing of a key once another has been saved since", async () => {
      const { api, dialog, user } = shown(A);
      const late = Promise.withResolvers<Awaited<ReturnType<typeof api.setKey>>>();
      vi.spyOn(api, "setKey")
        .mockReturnValueOnce(late.promise)
        .mockResolvedValueOnce({ status: "signed-in" });
      const typed = async (key: string) =>
        user.type(await dialog.findByLabelText("A new key for this server"), `${key}{Enter}`);
      await typed("key-for-a");
      await act(async () => api.emit({ type: "status", status: B }));
      await typed("key-for-b");
      expect(await dialog.findByText("Signed in.")).toBeDefined();
      await act(async () => late.resolve({ status: "provider-changed" }));
      expect(dialog.queryByRole("alert")).toBeNull();
      expect(dialog.getByText("Signed in.")).toBeDefined();
    });

    it.each([
      ["before", true],
      ["after", false],
    ])("says nothing of a key whose answer came %s a sign-in started since", async (_, before) => {
      const { api, dialog, user } = shown(A);
      const late = Promise.withResolvers<Awaited<ReturnType<typeof api.setKey>>>();
      vi.spyOn(api, "setKey").mockReturnValueOnce(late.promise);
      vi.spyOn(api, "signIn").mockResolvedValue({ status: "signed-in" });
      await user.type(
        await dialog.findByLabelText("A new key for this server"),
        "sample-key{Enter}",
      );
      const provider = { kind: "openrouter", signedIn: false } as const;
      await act(async () => api.emit({ type: "status", status: { ...FAKE_STATUS, provider } }));
      const answer = () => act(async () => late.resolve({ status: "provider-changed" }));
      if (before) {
        await answer();
        expect(await dialog.findByText(CHANGED)).toBeDefined();
      }
      await user.click(dialog.getByRole("button", { name: "Sign In with OpenRouter…" }));
      if (!before) await answer();
      expect(dialog.queryByText(CHANGED)).toBeNull();
    });
  });

  describe("a double-click on what opened it (#3181)", () => {
    it("changes nothing with its second click, whatever that lands on", async () => {
      const { api, enable, update, dialog } = shown();
      const off = await dialog.findByRole("button", { name: "Turn Off" });
      fireEvent.click(off, { detail: 2 });
      fireEvent.click(dialog.getByRole("radio", { name: /^Ollama/ }), { detail: 2 });
      expect(enable).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(await api.status()).toEqual(FAKE_STATUS);
      // One click of its own does.
      fireEvent.click(off, { detail: 1 });
      expect(enable).toHaveBeenCalledOnce();
    });

    it("isn't closed by a second click beside it, and is by one later", async () => {
      const now = vi.spyOn(performance, "now").mockReturnValue(1000);
      const close = vi.fn();
      const api = createFakeAssistant();
      render(<AssistantSettingsDialog opened={OPENING} onOpenChange={close} api={api} />);
      await screen.findByRole("button", { name: "Turn Off" });
      const overlay = document.querySelector('[data-slot="dialog-overlay"]') as Element;
      const outside = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
      now.mockReturnValue(1400);
      await outside.click(overlay);
      expect(close).not.toHaveBeenCalled();
      now.mockReturnValue(1600);
      await outside.click(overlay);
      expect(close).toHaveBeenCalledWith(false);
      now.mockRestore();
    });
  });

  it("is a line in Settings › Assistant that opens the dialog", async () => {
    const register = vi.fn((_entry: unknown) => () => undefined);
    let Dialog: ComponentType = () => null;
    const request = createDialogRequest();
    const remove = registerAssistantSettings(
      { register },
      {
        register: (dialog) => {
          Dialog = dialog.component;
          return () => undefined;
        },
      },
      createFakeAssistant(),
      request,
    );
    expect(register.mock.calls[0]?.[0]).toMatchObject({ id: "assistant", heading: "app" });
    render(<Dialog />);
    expect(screen.queryByRole("dialog")).toBeNull();

    request.open();
    expect(await screen.findByRole("dialog", { name: "Assistant" })).toBeDefined();
    remove();
    // What it's opened with outlives it: left open, it would open again by itself.
    expect(request.current()).toBeNull();
  });
});
