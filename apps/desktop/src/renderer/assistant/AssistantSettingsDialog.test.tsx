// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describedText } from "@webforge/test-utils";
import { type ComponentType, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { createFakeAssistant, FAKE_STATUS } from "../testing/fake-assistant.js";
import { AssistantSettingsDialog } from "./AssistantSettingsDialog.js";
import { registerAssistantSettings } from "./register-assistant-settings.js";

afterEach(cleanup);

/** One opening of the dialog, the same for each render of it. */
const OPENING = {};

function shown(status = FAKE_STATUS) {
  const api = createFakeAssistant({ status });
  const enable = vi.spyOn(api, "setEnabled");
  const update = vi.spyOn(api, "update");
  render(<AssistantSettingsDialog open opened={OPENING} onOpenChange={vi.fn()} api={api} />);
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

  it("turns it off at once", async () => {
    const { dialog, enable, user } = shown();

    await user.click(await dialog.findByRole("button", { name: "Turn Off" }));
    expect(enable).toHaveBeenCalledWith(false, ASSISTANT_CONSENT_VERSION);
    expect(await dialog.findByText("The assistant is off")).toBeDefined();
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
    render(<AssistantSettingsDialog open opened={OPENING} onOpenChange={vi.fn()} api={api} />);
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
    render(<AssistantSettingsDialog open opened={OPENING} onOpenChange={vi.fn()} api={api} />);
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
      <AssistantSettingsDialog open opened={{}} onOpenChange={vi.fn()} api={api} />,
    );
    expect(await screen.findByText("The assistant is on")).toBeDefined();

    rerender(
      <AssistantSettingsDialog open={false} opened={null} onOpenChange={vi.fn()} api={api} />,
    );
    // Changed elsewhere while it's closed (the panel, another window).
    await api.setEnabled(false, ASSISTANT_CONSENT_VERSION);
    rerender(<AssistantSettingsDialog open opened={{}} onOpenChange={vi.fn()} api={api} />);

    expect(await screen.findByText("The assistant is off")).toBeDefined();
    expect(screen.queryByText("The assistant is on")).toBeNull();
  });

  it("says nothing in the next opening of an action answered after a close (#2528)", async () => {
    const api = createFakeAssistant();
    const turningOff = Promise.withResolvers<typeof FAKE_STATUS>();
    vi.spyOn(api, "setEnabled").mockReturnValueOnce(turningOff.promise);
    const { rerender } = render(
      <AssistantSettingsDialog open opened={{}} onOpenChange={vi.fn()} api={api} />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Turn Off" }));
    rerender(
      <AssistantSettingsDialog open={false} opened={null} onOpenChange={vi.fn()} api={api} />,
    );
    rerender(<AssistantSettingsDialog open opened={{}} onOpenChange={vi.fn()} api={api} />);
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
        <AssistantSettingsDialog open opened={OPENING} onOpenChange={vi.fn()} api={api} />
      </StrictMode>,
    );
    const user = userEvent.setup({ delay: null });
    expect(await screen.findByText("The assistant is on")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Turn Off" }));

    expect(await screen.findByText("The assistant is off")).toBeDefined();
  });

  it("is a line in Settings › Assistant that opens the dialog", async () => {
    const register = vi.fn((_entry: unknown) => () => undefined);
    let Dialog: ComponentType = () => null;
    const settings = registerAssistantSettings(
      { register },
      {
        register: (dialog) => {
          Dialog = dialog.component;
          return () => undefined;
        },
      },
      createFakeAssistant(),
    );
    expect(register.mock.calls[0]?.[0]).toMatchObject({ id: "assistant", heading: "app" });
    render(<Dialog />);
    expect(screen.queryByRole("dialog")).toBeNull();

    settings.open();
    expect(await screen.findByRole("dialog", { name: "Assistant" })).toBeDefined();
    settings.remove();
  });
});
