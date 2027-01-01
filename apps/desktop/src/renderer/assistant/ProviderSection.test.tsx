// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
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
  const [changed, setChanged] = useState(false);
  return (
    <ProviderSection
      opened={OPENING}
      status={now}
      api={api}
      onStatus={setNow}
      providerChanged={changed}
      onKeyAsked={() => {
        setChanged(false);
        return () => setChanged(true);
      }}
      onProviderChosen={() => setChanged(false)}
    />
  );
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
    expect(api.setKey).toHaveBeenCalledWith("sk-test", {
      kind: "server",
      baseUrl: "http://ai.example.org/v1",
    });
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
            providerChanged={false}
            onKeyAsked={() => vi.fn()}
            onProviderChosen={vi.fn()}
          />
        </DialogContent>
      </Dialog>
    );
    const view = render(draw(provider));
    return {
      api,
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

  it("asks about a key not saved, but not while it's being saved (#3085)", async () => {
    const { api, closing, user } = inDialog({
      kind: "server",
      baseUrl: "https://ai.example.org/v1",
      hasKey: false,
      onLocalNetwork: false,
    });
    const save = Promise.withResolvers<Outcome>();
    api.setKey.mockReturnValueOnce(save.promise);
    const field = screen.getByLabelText("Key for this server, if it needs one");
    await user.type(field, "sample-key");
    await user.click(screen.getByRole("button", { name: "Save Key" }));
    // Discard couldn't stop it: main keeps the key all the same.
    await user.keyboard("{Escape}");
    expect(question()).toBeNull();
    expect(closing).toHaveBeenCalledWith(false);

    // Another key typed meanwhile, or one that couldn't be saved, would be lost.
    closing.mockClear();
    await user.type(field, "-2");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));
    await user.type(field, "{Backspace}{Backspace}");
    await act(async () => save.reject(new Error("IPC failed")));
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    expect(closing).not.toHaveBeenCalled();
  });
});

describe("a sign-in step main couldn't take, or takes a while over (#3085)", () => {
  const withCode = async () => {
    const set = shown();
    const start = Promise.withResolvers<Outcome>();
    set.api.signIn.mockReturnValueOnce(start.promise);
    await set.user.click(screen.getByRole("button", { name: "Sign In with a Code…" }));
    await set.user.type(
      screen.getByRole("textbox", { name: "The code OpenRouter shows" }),
      "sample-code",
    );
    return { ...set, start };
  };

  it("says Cancel failed until it's pressed again or the sign-in ends", async () => {
    const { api, user, start } = await withCode();
    api.cancelSignIn.mockRejectedValue(new Error("IPC failed"));
    const cancel = screen.getByRole("button", { name: "Cancel" });
    await user.click(cancel);
    const said = await screen.findByRole("alert");
    expect(said.textContent).toMatch(/couldn't cancel signing in/);
    await user.click(cancel);
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(said));

    await act(async () => start.resolve({ status: "timed-out" }));
    // Only how the sign-in ended is said now.
    expect(screen.getByRole("alert").textContent).toBe("Signing in took too long. Try again.");
    // Nor for the next sign-in.
    api.signIn.mockReturnValueOnce(new Promise(() => undefined));
    await user.click(screen.getByRole("button", { name: "Sign In with OpenRouter…" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says that Cancel failed only where Cancel is", async () => {
    const { api, user } = await withCode();
    api.cancelSignIn.mockRejectedValue(new Error("IPC failed"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByRole("alert");
    api.update.mockReturnValueOnce(new Promise(() => undefined));
    await user.click(screen.getByRole("radio", { name: /Ollama/ }));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.queryByText(/couldn't cancel signing in/)).toBeNull();
  });

  it("says Signing In… and sends a code once, however often it's sent", async () => {
    const { api, user } = await withCode();
    const finish = Promise.withResolvers<Outcome>();
    api.finishSignIn.mockReturnValueOnce(finish.promise);
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    const busy = screen.getByRole("button", { name: "Signing In…" });
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(busy)).toBe("Signing you in: wait for it, or cancel it.");
    await user.type(screen.getByRole("textbox", { name: "The code OpenRouter shows" }), "{Enter}");
    expect(api.finishSignIn).toHaveBeenCalledOnce();
    await act(async () => finish.resolve({ status: "refused" }));
    expect(screen.getByRole("button", { name: "Sign In" })).toBeDefined();
  });

  it("says nothing in a later sign-in of what an earlier one answers", async () => {
    const { api, user, start } = await withCode();
    const finish = Promise.withResolvers<Outcome>();
    api.finishSignIn.mockReturnValueOnce(finish.promise);
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => start.resolve({ status: "cancelled" }));
    api.signIn.mockReturnValueOnce(new Promise(() => undefined));
    await user.click(screen.getByRole("button", { name: "Sign In with a Code…" }));
    // The code's own answer, late: this sign-in is still waiting for its code.
    await act(async () => finish.resolve({ status: "refused" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeDefined();
  });
});

describe("a key being saved (#3085)", () => {
  const server = (baseUrl: string): AssistantStatus["provider"] => ({
    kind: "server",
    baseUrl,
    hasKey: false,
    onLocalNetwork: false,
  });
  const keyField = () =>
    screen.getByLabelText<HTMLInputElement>("Key for this server, if it needs one");

  it("keeps a key that couldn't be saved, hidden, and says so", async () => {
    const { api, user } = shown(server("https://ai.example.org/v1"));
    const save = Promise.withResolvers<Outcome>();
    api.setKey.mockReturnValueOnce(save.promise);
    await user.type(keyField(), "sample-key");
    await user.click(screen.getByRole("button", { name: "Show key" }));
    expect(keyField().type).toBe("text");

    await user.click(screen.getByRole("button", { name: "Save Key" }));
    expect(keyField().type).toBe("password");
    const busy = screen.getByRole("button", { name: "Saving…" });
    expect(describedText(busy)).toBe("Saving your key: wait for it to be kept.");
    await user.type(keyField(), "{Enter}");
    expect(api.setKey).toHaveBeenCalledOnce();

    await act(async () => save.reject(new Error("IPC failed")));
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't save the key\. Try again\./);
    expect(keyField().value).toBe("sample-key");
    expect(screen.getByRole("button", { name: "Save Key" }).getAttribute("aria-disabled")).not.toBe(
      "true",
    );
  });

  it("empties the field once saved, but not of a key pasted meanwhile", async () => {
    const { api, user } = shown(server("https://ai.example.org/v1"));
    const save = Promise.withResolvers<Outcome>();
    api.setKey.mockReturnValueOnce(save.promise);
    await user.type(keyField(), "sample-key");
    await user.click(screen.getByRole("button", { name: "Save Key" }));
    await user.type(keyField(), "-2");
    await act(async () => save.resolve({ status: "signed-in" }));
    expect(keyField().value).toBe("sample-key-2");

    api.setKey.mockResolvedValueOnce({ status: "signed-in" });
    await user.click(screen.getByRole("button", { name: "Save Key" }));
    await waitFor(() => expect(keyField().value).toBe(""));
  });

  it("keeps a key when another provider couldn't be used, and lets it go once one is", async () => {
    const { api, user } = shown(server("https://ai.example.org/v1"));
    await user.type(keyField(), "sample-key");
    api.update.mockRejectedValueOnce(new Error("IPC failed"));
    await user.click(screen.getByRole("radio", { name: /Ollama/ }));
    await screen.findByRole("alert");
    expect(keyField().value).toBe("sample-key");

    const change = Promise.withResolvers<AssistantStatus>();
    api.update.mockReturnValueOnce(change.promise);
    await user.click(screen.getByRole("radio", { name: /Ollama/ }));
    // Out of sight at once, as Ollama takes no key.
    expect(keyField().closest(".hidden")).not.toBeNull();
    await act(async () => change.resolve({ ...FAKE_STATUS, provider: OLLAMA }));
    expect(screen.queryByLabelText("Key for this server, if it needs one")).toBeNull();
  });

  it("lets a key go once main has another server's address, not before", async () => {
    const { api, user } = shown(server("https://ai.example.org/v1"));
    await user.type(keyField(), "sample-key");
    const address = screen.getByRole("textbox", { name: "Server address" });
    await user.clear(address);
    await user.type(address, "https://other.example.org/v1");
    expect(keyField().value).toBe("sample-key");
    api.update.mockRejectedValueOnce(new Error("IPC failed"));
    await user.click(screen.getByRole("button", { name: "Use This Server" }));
    await screen.findByRole("alert");
    expect(keyField().value).toBe("sample-key");

    api.update.mockResolvedValueOnce({
      ...FAKE_STATUS,
      provider: server("https://other.example.org/v1"),
    });
    await user.click(screen.getByRole("button", { name: "Use This Server" }));
    await waitFor(() => expect(keyField().value).toBe(""));
    expect(api.setKey).not.toHaveBeenCalled();
  });
});

describe("a server's key that isn't kept (#3135)", () => {
  const server = (baseUrl: string, onLocalNetwork: boolean) =>
    ({ kind: "server", baseUrl, hasKey: false, onLocalNetwork }) as const;

  it.each([
    [
      "on the network",
      server("http://192.168.1.20:8080/v1", true),
      "The server at 192.168.1.20:8080 didn't answer. Check that it's running and that its computer is awake, then try again.",
    ],
    [
      "on the internet",
      server("https://ai.example.org/v1", false),
      "The server at ai.example.org didn't answer. Check its address, that it's running, and your internet connection, then try again.",
    ],
  ])("names a server %s that didn't answer", async (_, provider, words) => {
    const { api, user } = shown(provider);
    api.setKey.mockResolvedValue({ status: "offline" });
    await user.type(
      screen.getByLabelText("Key for this server, if it needs one"),
      "sample-key{Enter}",
    );
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect(api.setKey).toHaveBeenCalledWith("sample-key", {
      kind: "server",
      baseUrl: provider.baseUrl,
    });
  });

  it("says the provider changed until a key is saved again or another is chosen", async () => {
    const { api, user } = shown(server("https://ai.example.org/v1", false));
    api.setKey.mockResolvedValueOnce({ status: "provider-changed" });
    const field = screen.getByLabelText("Key for this server, if it needs one");
    await user.type(field, "sample-key{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The provider changed before this key was saved, so it wasn't kept. Check which one is chosen, then enter its key if it needs one.",
    );
    const save = Promise.withResolvers<Outcome>();
    api.setKey.mockReturnValueOnce(save.promise);
    await user.click(screen.getByRole("button", { name: "Save Key" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => save.resolve({ status: "provider-changed" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("radio", { name: /Ollama/ }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
