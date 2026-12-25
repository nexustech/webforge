// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@webforge/editor-ui";
import { describedText } from "@webforge/test-utils";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantApi, AssistantStatus } from "../../shared/ipc/assistant.js";
import { FAKE_STATUS } from "../testing/fake-assistant.js";
import { watchLogs } from "../testing/log-watch.test-helper.js";
import { ProviderSection } from "./ProviderSection.js";

afterEach(cleanup);

/** How a sign-in step came out. */
type Outcome = Awaited<ReturnType<AssistantApi["signIn"]>>;

/** A model on this computer, as main's status names it. */
const OLLAMA = {
  kind: "ollama",
  baseUrl: "http://localhost:11434/v1",
  onLocalNetwork: true,
} as const;
const LM_STUDIO = {
  kind: "lmstudio",
  baseUrl: "http://localhost:1234/v1",
  onLocalNetwork: true,
} as const;

/** The section, keeping the status main answers, as Assistant settings does. */
function Kept({ status, api }: { readonly status: AssistantStatus; readonly api: SectionApi }) {
  const [now, setNow] = useState(status);
  return <ProviderSection opened={OPENING} status={now} api={api} onStatus={setNow} />;
}

/** Assistant settings' opening, the same for each draw. */
const OPENING = {};

type SectionApi = Parameters<typeof ProviderSection>[0]["api"];

function shown(provider: AssistantStatus["provider"] = { kind: "openrouter", signedIn: false }) {
  const status: AssistantStatus = { ...FAKE_STATUS, provider };
  const api = {
    update: vi.fn<AssistantApi["update"]>(async () => status),
    signIn: vi.fn<AssistantApi["signIn"]>(),
    finishSignIn: vi.fn<AssistantApi["finishSignIn"]>(),
    cancelSignIn: vi.fn<AssistantApi["cancelSignIn"]>(async () => null),
    setKey: vi.fn<AssistantApi["setKey"]>(),
  };
  render(<Kept status={status} api={api} />);
  return { api, user: userEvent.setup({ delay: null }) };
}

describe("where the assistant's requests go (ADR 0026 §2–§3)", () => {
  it("signs in to OpenRouter through the browser, waiting with Cancel meanwhile", async () => {
    const { api, user } = shown();
    const start = Promise.withResolvers<Outcome>();
    api.signIn.mockReturnValue(start.promise);

    await user.click(screen.getByRole("button", { name: "Sign In with OpenRouter…" }));
    expect(api.signIn).toHaveBeenCalledWith("browser");
    expect(screen.getByRole("status").textContent).toBe("Finish signing in in your browser.");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.cancelSignIn).toHaveBeenCalledOnce();

    start.resolve({ status: "cancelled" });
    expect(
      await screen.findByText("Sign-in cancelled. Sign in again when you're ready."),
    ).toBeDefined();
  });

  it("signs in with a pasted code, asking again after a wrong one", async () => {
    const { api, user } = shown();
    const start = Promise.withResolvers<Outcome>();
    api.signIn.mockReturnValue(start.promise);
    api.finishSignIn.mockResolvedValueOnce({ status: "refused" });
    api.finishSignIn.mockResolvedValueOnce({ status: "signed-in" });

    await user.click(screen.getByRole("button", { name: "Sign In with a Code…" }));
    const field = screen.getByRole("textbox", { name: "The code OpenRouter shows" });
    // With no code, Sign In is off and says why; Enter sends nothing (#1677).
    const finish = screen.getByRole("button", { name: "Sign In" });
    expect(finish.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(finish)).toBe("No code yet: paste it first.");
    await user.type(field, "  {Enter}");
    expect(api.finishSignIn).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, "wrong{Enter}");
    expect(await screen.findByText(/That wasn't accepted/)).toBeDefined();
    expect(screen.getByRole("textbox", { name: "The code OpenRouter shows" })).toBeDefined();

    await user.clear(field);
    await user.type(field, "right{Enter}");
    expect(api.finishSignIn).toHaveBeenLastCalledWith("right");
    start.resolve({ status: "signed-in" });
    expect(await screen.findByText("Signed in.")).toBeDefined();
  });

  it("changes the provider in main, and takes another server by its address", async () => {
    const { api, user } = shown();

    await user.click(screen.getByRole("radio", { name: /Ollama on this computer/ }));
    expect(api.update).toHaveBeenCalledWith({ provider: { kind: "ollama" } });

    await user.click(screen.getByRole("radio", { name: /Another server/ }));
    const use = screen.getByRole("button", { name: "Use This Server" });
    // Off, saying why to the keyboard too (#1677).
    expect(use.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(use)).toBe(
      "No web address yet: enter the server's, starting with https:// or http://.",
    );
    // Typed, but not a web address: a reason of its own (#1773).
    await user.type(screen.getByRole("textbox", { name: "Server address" }), "localhost:11434");
    expect(describedText(use)).toBe(
      "Not a web address: enter one starting with https:// or http://, such as http://localhost:11434.",
    );
    await user.clear(screen.getByRole("textbox", { name: "Server address" }));
    await user.type(
      screen.getByRole("textbox", { name: "Server address" }),
      "https://ai.example.org/v1",
    );
    await user.click(use);
    expect(api.update).toHaveBeenLastCalledWith({
      provider: { kind: "server", baseUrl: "https://ai.example.org/v1" },
    });
  });

  it("goes back to where requests go when main can't change it, and says so (#2696)", async () => {
    const { api, user } = shown();
    api.update.mockRejectedValueOnce(new Error("keychain"));
    const ollama = screen.getByRole<HTMLInputElement>("radio", { name: /Ollama on this computer/ });

    await user.click(ollama);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Webforge couldn't change where requests go. Try again.",
    );
    expect(ollama.checked).toBe(false);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /OpenRouter/ }).checked).toBe(true);

    await user.click(ollama);
    expect(api.update).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("says a second failure again, taking the first away as it's asked (#2696)", async () => {
    const { api, user } = shown();
    const again = Promise.withResolvers<AssistantStatus>();
    api.update.mockRejectedValueOnce(new Error("keychain")).mockReturnValueOnce(again.promise);
    const ollama = screen.getByRole<HTMLInputElement>("radio", { name: /Ollama on this computer/ });

    await user.click(ollama);
    expect(await screen.findByRole("alert")).toBeDefined();
    await user.click(ollama);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => again.reject(new Error("keychain")));
    expect(screen.getByRole("alert")).toBeDefined();
    expect(ollama.checked).toBe(false);
  });

  it("shows the last provider picked when an earlier change fails after it (#2696)", async () => {
    const { api, user } = shown();
    const ollama = Promise.withResolvers<AssistantStatus>();
    const lmstudio = Promise.withResolvers<AssistantStatus>();
    api.update.mockReturnValueOnce(ollama.promise).mockReturnValueOnce(lmstudio.promise);
    const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>("radio", { name });

    await user.click(radio(/Ollama on this computer/));
    await user.click(radio(/LM Studio on this computer/));
    await act(async () => ollama.reject(new Error("keychain")));
    // Not the last one asked for: it says nothing, and moves nothing.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(radio(/LM Studio on this computer/).checked).toBe(true);

    await act(async () => lmstudio.resolve({ ...FAKE_STATUS, provider: LM_STUDIO }));
    expect(radio(/LM Studio on this computer/).checked).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows where requests go when the last change fails after an earlier one was made (#2696)", async () => {
    const { api, user } = shown();
    const ollama = Promise.withResolvers<AssistantStatus>();
    const lmstudio = Promise.withResolvers<AssistantStatus>();
    api.update.mockReturnValueOnce(ollama.promise).mockReturnValueOnce(lmstudio.promise);
    const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>("radio", { name });

    await user.click(radio(/Ollama on this computer/));
    await user.click(radio(/LM Studio on this computer/));
    await act(async () => ollama.resolve({ ...FAKE_STATUS, provider: OLLAMA }));
    await act(async () => lmstudio.reject(new Error("keychain")));

    // Main kept Ollama: the choice goes back to where requests go now, not to where they went.
    expect(screen.getByRole("alert")).toBeDefined();
    expect(radio(/Ollama on this computer/).checked).toBe(true);
  });

  it("keeps another server's address typed when main can't change to it (#2696)", async () => {
    const { api, user } = shown();
    api.update.mockRejectedValueOnce(new Error("keychain"));
    await user.click(screen.getByRole("radio", { name: /Another server/ }));
    await user.type(
      screen.getByRole("textbox", { name: "Server address" }),
      "https://ai.example.org/v1",
    );

    await user.click(screen.getByRole("button", { name: "Use This Server" }));
    expect(await screen.findByRole("alert")).toBeDefined();
    // Back on OpenRouter, where requests still go; the address waits to be used again (§2).
    expect(screen.queryByRole("textbox", { name: "Server address" })).toBeNull();
    await user.click(screen.getByRole("radio", { name: /Another server/ }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Server address" }).value).toBe(
      "https://ai.example.org/v1",
    );
  });

  it("takes only a web address for another server, and says a key won't go over http (#1020 review)", async () => {
    const { api, user } = shown();
    await user.click(screen.getByRole("radio", { name: /Another server/ }));
    const field = screen.getByRole("textbox", { name: "Server address" });
    const use = screen.getByRole("button", { name: "Use This Server" });

    await user.type(field, "ollama.local:11434/v1{Enter}");
    expect(use.getAttribute("aria-disabled")).toBe("true");
    expect(api.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ provider: expect.objectContaining({ kind: "server" }) }),
    );
    // The line under the field; the button says the same as its reason (#1677).
    expect(screen.getByText(/starting with https:\/\//, { selector: "p" })).toBeDefined();

    await user.clear(field);
    await user.type(field, "http://ai.example.org/v1");
    expect(use.getAttribute("aria-disabled")).toBe("false");
    expect(describedText(use)).toBe("");
    expect(screen.getByText(/no key will be sent to it/)).toBeDefined();

    await user.clear(field);
    await user.type(field, "http://localhost:11434/v1");
    expect(screen.queryByText(/no key will be sent to it/)).toBeNull();
  });

  it("shows another server's key typed on request, and writes it nowhere (#1735, #1794)", async () => {
    const { user } = shown({
      kind: "server",
      baseUrl: "https://ai.example.org/v1",
      hasKey: false,
      onLocalNetwork: false,
    });
    const logs = watchLogs();
    const key = screen.getByLabelText<HTMLInputElement>("Key for this server, if it needs one");
    await user.type(key, "test-only-server-key-1794");
    expect(key.type).toBe("password");

    await user.click(screen.getByRole("button", { name: "Show key" }));
    expect(key.type).toBe("text");
    await user.click(screen.getByRole("button", { name: "Show key" }));
    expect(key.type).toBe("password");
    expect(logs.holds("test-only-server-key-1794")).toBe(false);
    logs.stop();
  });

  it("saves another server's key, saying why it wasn't taken", async () => {
    const { api, user } = shown({
      kind: "server",
      baseUrl: "http://ai.example.org/v1",
      hasKey: false,
      onLocalNetwork: false,
    });
    api.setKey.mockResolvedValue({ status: "insecure-server" });
    // With no key, Save Key is off and says why; Enter sends nothing (#1677).
    const save = screen.getByRole("button", { name: "Save Key" });
    expect(describedText(save)).toBe("No key yet: paste it first.");
    await user.type(screen.getByLabelText("Key for this server, if it needs one"), "{Enter}");
    expect(api.setKey).not.toHaveBeenCalled();

    await user.type(
      screen.getByLabelText("Key for this server, if it needs one"),
      "sk-test{Enter}",
    );
    expect(api.setKey).toHaveBeenCalledWith("sk-test");
    // An http:// server that isn't on this computer (6.9a part 5).
    expect(await screen.findByText(/would travel unencrypted/)).toBeDefined();
  });
});

describe("what Assistant settings asks about before closing (#1439)", () => {
  /** The section in a dialog, as Assistant settings draws it, starting from `provider`. */
  function inDialog(provider: AssistantStatus["provider"]) {
    const closing = vi.fn();
    const api = {
      update: vi.fn<AssistantApi["update"]>(async () => ({ ...FAKE_STATUS, provider })),
      signIn: vi.fn<AssistantApi["signIn"]>(),
      finishSignIn: vi.fn<AssistantApi["finishSignIn"]>(),
      cancelSignIn: vi.fn<AssistantApi["cancelSignIn"]>(async () => null),
      setKey: vi.fn<AssistantApi["setKey"]>(),
    };
    const draw = (now: AssistantStatus["provider"]) => (
      <Dialog open onOpenChange={closing}>
        <DialogContent>
          <DialogTitle>Assistant</DialogTitle>
          <DialogDescription>Where its requests go.</DialogDescription>
          <ProviderSection
            opened={OPENING}
            status={{ ...FAKE_STATUS, provider: now }}
            api={api}
            onStatus={vi.fn()}
          />
        </DialogContent>
      </Dialog>
    );
    const view = render(draw(provider));
    return {
      closing,
      user: userEvent.setup({ delay: null }),
      redraw: (now: AssistantStatus["provider"]) => view.rerender(draw(now)),
    };
  }
  const question = () => screen.queryByRole("alertdialog", { name: "Discard your changes?" });

  it("asks nothing once another server is swapped for OpenRouter and saved", async () => {
    const { closing, user, redraw } = inDialog({
      kind: "server",
      baseUrl: "http://localhost:8080/",
      hasKey: false,
      onLocalNetwork: true,
    });
    await user.click(screen.getByRole("radio", { name: /OpenRouter/ }));
    redraw({ kind: "openrouter", signedIn: false });
    await user.keyboard("{Escape}");
    expect(question()).toBeNull();
    expect(closing).toHaveBeenCalledWith(false);
  });

  it("asks about another server's address typed and not used yet", async () => {
    const { closing, user } = inDialog({ kind: "openrouter", signedIn: false });
    await user.click(screen.getByRole("radio", { name: /Another server/ }));
    await user.type(screen.getByRole("textbox", { name: /address/i }), "http://localhost:1234");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    expect(closing).not.toHaveBeenCalled();
  });
});
