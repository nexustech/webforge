// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describedText } from "@webforge/test-utils";
import { Profiler } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantApi, AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import { FAKE_MODEL, FAKE_STATUS } from "../testing/fake-assistant.js";
import { watchLogs } from "../testing/log-watch.test-helper.js";
import { ModelSection } from "./ModelSection.js";

afterEach(cleanup);

/** Assistant settings' opening, the same for each draw. */
const OPENING = {};

const PRICEY: AssistantModel = {
  ...FAKE_MODEL,
  id: "example/model-large",
  name: "Example Large",
  tested: false,
  perReplyUsd: 2.5,
  pricey: true,
};

function shown(status: AssistantStatus = FAKE_STATUS, models = [FAKE_MODEL, PRICEY]) {
  const api = {
    models: vi.fn<AssistantApi["models"]>(async () => ({ status: "ok", models })),
    update: vi.fn<AssistantApi["update"]>(async () => status),
    setKey: vi.fn<AssistantApi["setKey"]>(async () => ({ status: "signed-in" })),
  };
  render(
    <ModelSection
      opened={OPENING}
      status={status}
      api={api}
      onStatus={vi.fn()}
      onProviderChanged={vi.fn()}
    />,
  );
  return { api, user: userEvent.setup({ delay: null }) };
}

describe("which model answers (AIA-8, ADR 0026 §2)", () => {
  it("lists the models with their rough cost and the tested ones marked", async () => {
    shown();
    const list = await screen.findByRole("combobox", { name: "The model that answers" });

    expect([...(list as HTMLSelectElement).options].map((option) => option.textContent)).toEqual([
      "Example Medium, Example AI · about $0.30 a reply · tested",
      "Example Large, Example AI · about $2.50 a reply",
    ]);
  });

  it("asks once before a costlier model, and changes nothing if cancelled", async () => {
    const { api, user } = shown();
    const list = await screen.findByRole("combobox", { name: "The model that answers" });

    await user.selectOptions(list, "example/model-large");
    const ask = within(screen.getByRole("alertdialog", { name: "Use a Costlier Model?" }));
    expect(ask.getByText(/about \$2\.50 a reply/)).toBeDefined();
    await user.click(ask.getByRole("button", { name: "Cancel" }));
    expect(api.update).not.toHaveBeenCalled();

    await user.selectOptions(list, "example/model-large");
    await user.click(screen.getByRole("button", { name: "Use This Model" }));
    expect(api.update).toHaveBeenCalledWith({ modelId: "example/model-large" });
  });

  it("allows models that may keep requests only after a warning (AIA-7)", async () => {
    const { api, user } = shown();
    await user.click(screen.getByText("Advanced"));

    await user.click(screen.getByRole("checkbox", { name: /Allow models that may keep requests/ }));
    expect(api.update).not.toHaveBeenCalled();
    const warning = within(
      screen.getByRole("alertdialog", { name: "Allow Models That May Keep Requests?" }),
    );
    expect(warning.getByText(/use it to train its models/)).toBeDefined();
    await user.click(warning.getByRole("button", { name: "Allow Them" }));
    expect(api.update).toHaveBeenCalledWith({ allowRetainingModels: true });
  });

  it("turns Review before applying on and off at once (AIA-5, 6.9e)", async () => {
    const { api, user } = shown();
    await user.click(screen.getByText("Advanced"));
    const review = screen.getByRole("checkbox", { name: /Review changes before they're made/ });
    expect((review as HTMLInputElement).checked).toBe(false);
    await user.click(review);
    expect(api.update).toHaveBeenCalledWith({ reviewBeforeApplying: true });
  });

  it("says beside it when the model couldn't be changed, until another is asked for (#2754)", async () => {
    const { api, user } = shown(FAKE_STATUS, [
      FAKE_MODEL,
      PRICEY,
      { ...PRICEY, id: "example/model-small", name: "Example Small", pricey: false },
    ]);
    const list = await screen.findByRole("combobox", { name: "The model that answers" });
    const NOT_CHANGED = "Webforge couldn't change the model. Try again.";

    api.update.mockRejectedValueOnce(new Error("disk"));
    await user.selectOptions(list, "example/model-small");
    expect((await screen.findByRole("alert")).textContent).toBe(NOT_CHANGED);
    expect((list as HTMLSelectElement).value).toBe(FAKE_MODEL.id);
    await user.selectOptions(list, "example/model-small");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    // A costlier one, once agreed to.
    api.update.mockRejectedValueOnce(new Error("disk"));
    await user.selectOptions(list, "example/model-large");
    await user.click(screen.getByRole("button", { name: "Use This Model" }));
    expect((await screen.findByRole("alert")).textContent).toBe(NOT_CHANGED);
  });

  it("says no more of a model once requests go to another provider (#2754)", async () => {
    const api = {
      models: vi.fn<AssistantApi["models"]>(async () => ({
        status: "ok",
        models: [FAKE_MODEL, { ...PRICEY, pricey: false }],
      })),
      update: vi.fn<AssistantApi["update"]>().mockRejectedValue(new Error("disk")),
      setKey: vi.fn<AssistantApi["setKey"]>(),
    };
    const section = (status: AssistantStatus) => (
      <ModelSection
        opened={OPENING}
        status={status}
        api={api}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />
    );
    const { rerender } = render(section(FAKE_STATUS));
    const user = userEvent.setup({ delay: null });
    const list = await screen.findByRole("combobox", { name: "The model that answers" });
    await user.selectOptions(list, "example/model-large");
    await screen.findByRole("alert");

    rerender(
      section({
        ...FAKE_STATUS,
        provider: { kind: "ollama", baseUrl: "http://localhost:11434/v1", onLocalNetwork: true },
      }),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    // For good: coming back to OpenRouter asks afresh.
    rerender(section(FAKE_STATUS));
    await screen.findByRole("combobox", { name: "The model that answers" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["Review changes before they're made", undefined],
    ["Allow models that may keep requests", "Allow Them"],
  ])("says so when “%s” couldn't be changed (#2754)", async (name, confirm) => {
    const { api, user } = shown();
    api.update.mockRejectedValueOnce(new Error("disk"));
    await user.click(screen.getByText("Advanced"));
    await user.click(screen.getByRole("checkbox", { name: new RegExp(name) }));
    if (confirm !== undefined) await user.click(screen.getByRole("button", { name: confirm }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Webforge couldn't change this setting. Try again.",
    );
  });

  it("takes an OpenRouter key pasted instead of signing in (AIA-1)", async () => {
    const { api, user } = shown();
    await user.click(screen.getByText("Advanced"));
    // With no key, Save Key is off and says why; Enter sends nothing (#1677).
    const save = screen.getByRole("button", { name: "Save Key" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(save)).toBe("No key yet: paste it first.");
    await user.type(screen.getByLabelText("An OpenRouter key, instead of signing in"), "{Enter}");
    expect(api.setKey).not.toHaveBeenCalled();

    await user.type(
      screen.getByLabelText("An OpenRouter key, instead of signing in"),
      "sk-or-1{Enter}",
    );
    expect(api.setKey).toHaveBeenCalledWith("sk-or-1", { kind: "openrouter" });
    expect(await screen.findByText("Signed in.")).toBeDefined();
  });

  it("keeps OpenRouter's own words when it can't be reached as a key is checked (#3135)", async () => {
    const { api, user } = shown();
    api.setKey.mockResolvedValueOnce({ status: "offline" });
    await user.click(screen.getByText("Advanced"));
    await user.type(
      screen.getByLabelText("An OpenRouter key, instead of signing in"),
      "sample-key{Enter}",
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The provider couldn't be reached. Check your internet connection.",
    );
  });

  it("shows the key typed on request, hides it again once saved, and writes it nowhere (#1735, #1794)", async () => {
    const { user } = shown();
    await user.click(screen.getByText("Advanced"));
    const logs = watchLogs();
    const key = screen.getByLabelText<HTMLInputElement>("An OpenRouter key, instead of signing in");
    await user.type(key, "test-only-key-1794");
    expect(key.type).toBe("password");

    await user.click(screen.getByRole("button", { name: "Show key" }));
    expect(key.type).toBe("text");
    // Saved, the field empties: the next key pasted starts hidden.
    await user.click(screen.getByRole("button", { name: "Save Key" }));
    await waitFor(() => expect(key.value).toBe(""));
    expect(key.type).toBe("password");
    expect(logs.holds("test-only-key-1794")).toBe(false);
    logs.stop();
  });

  it("reads the list again for a new server address, never offering the old one's", async () => {
    const at = (baseUrl: string): AssistantStatus => ({
      ...FAKE_STATUS,
      provider: { kind: "server", baseUrl, hasKey: false, onLocalNetwork: false },
      model: null,
    });
    let answer: (models: AssistantModel[]) => void = () => undefined;
    const api = {
      models: vi.fn<AssistantApi["models"]>(
        () => new Promise((resolve) => (answer = (models) => resolve({ status: "ok", models }))),
      ),
      update: vi.fn<AssistantApi["update"]>(),
      setKey: vi.fn<AssistantApi["setKey"]>(),
    };
    const { rerender } = render(
      <ModelSection
        opened={OPENING}
        status={at("http://localhost:8080/v1")}
        api={api}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />,
    );
    answer([FAKE_MODEL]);
    expect(await screen.findByRole("combobox", { name: "The model that answers" })).toBeDefined();

    rerender(
      <ModelSection
        opened={OPENING}
        status={at("http://localhost:9090/v1")}
        api={api}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />,
    );
    expect(api.models).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("combobox")).toBeNull();
    // Being read: the shared loading line, which says so once a second has passed (#2009).
    expect(screen.getByRole("status")).toBeDefined();
    answer([PRICEY]);
    const list = await screen.findByRole("combobox", { name: "The model that answers" });
    expect([...(list as HTMLSelectElement).options].map((option) => option.value)).toEqual([
      "",
      "example/model-large",
    ]);
  });

  it("drops the old provider's list that comes after the change, loading the new one's (#2532)", async () => {
    const answers: ((models: AssistantModel[]) => void)[] = [];
    const api = {
      models: vi.fn<AssistantApi["models"]>(
        () => new Promise((resolve) => answers.push((models) => resolve({ status: "ok", models }))),
      ),
      update: vi.fn<AssistantApi["update"]>(),
      setKey: vi.fn<AssistantApi["setKey"]>(),
    };
    const { rerender } = render(
      <ModelSection
        opened={OPENING}
        status={FAKE_STATUS}
        api={api}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />,
    );
    const local: AssistantStatus = {
      ...FAKE_STATUS,
      provider: { kind: "lmstudio", baseUrl: "http://localhost:1234/v1", onLocalNetwork: false },
      model: null,
    };
    // OpenRouter's list is still being read when LM Studio is picked.
    rerender(
      <ModelSection
        opened={OPENING}
        status={local}
        api={api}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />,
    );
    expect(api.models).toHaveBeenCalledTimes(2);
    // The late answer, with what it sets settled.
    await act(async () => answers[0]?.([PRICEY]));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("status")).toBeDefined();

    answers[1]?.([FAKE_MODEL]);
    const list = await screen.findByRole("combobox", { name: "The model that answers" });
    expect([...(list as HTMLSelectElement).options].map((option) => option.value)).toEqual([
      "",
      FAKE_MODEL.id,
    ]);
  });

  it("shows the model that answers even when the list no longer offers it", async () => {
    const retaining = { ...PRICEY, id: "example/model-keeps", name: "Example Keeps" };
    shown({ ...FAKE_STATUS, model: retaining });
    const list = (await screen.findByRole("combobox", {
      name: "The model that answers",
    })) as HTMLSelectElement;

    expect(list.value).toBe("example/model-keeps");
    expect(list.selectedOptions[0]?.textContent).toMatch(/^Example Keeps/);
  });

  it("asks to sign in first, and words why the list can't be read", async () => {
    const signedOut = shown({ ...FAKE_STATUS, provider: { kind: "openrouter", signedIn: false } });
    expect(screen.getByText("Sign in to OpenRouter to choose a model.")).toBeDefined();
    expect(signedOut.api.models).not.toHaveBeenCalled();
    cleanup();

    const offline = {
      models: vi.fn<AssistantApi["models"]>(async () => ({ status: "offline" })),
      update: vi.fn<AssistantApi["update"]>(),
      setKey: vi.fn<AssistantApi["setKey"]>(),
    };
    render(
      <ModelSection
        opened={OPENING}
        status={FAKE_STATUS}
        api={offline}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't be reached/);
  });
});

describe("the model list's Try Again (#2666)", () => {
  /** LM Studio on another computer of the network, whose list didn't answer. */
  const NEARBY: AssistantStatus = {
    ...FAKE_STATUS,
    provider: { kind: "lmstudio", baseUrl: "http://192.168.1.101:1234/v1", onLocalNetwork: true },
  };

  /** Main for the section: its list answered in turn by each of `answers`, a code or the models. */
  function answering(...answers: (string | AssistantModel[])[]) {
    let release: () => void = () => undefined;
    const api = {
      models: vi.fn<AssistantApi["models"]>(async () => {
        const answer = answers.shift() ?? [FAKE_MODEL];
        // The second read waits, so the loading line can be seen.
        if (api.models.mock.calls.length > 1) await new Promise<void>((go) => (release = go));
        if (answer === "rejected") throw new Error("IPC down");
        return typeof answer === "string"
          ? ({ status: answer } as Awaited<ReturnType<AssistantApi["models"]>>)
          : { status: "ok", models: answer };
      }),
      update: vi.fn<AssistantApi["update"]>(),
      setKey: vi.fn<AssistantApi["setKey"]>(),
    };
    return { api, release: () => release() };
  }

  /** The section, its list answered in turn by each of `answers`: a code, or the models. */
  function failing(status: AssistantStatus, ...answers: (string | AssistantModel[])[]) {
    const { api, release } = answering(...answers);
    render(
      <ModelSection
        opened={OPENING}
        status={status}
        api={api}
        onStatus={vi.fn()}
        onProviderChanged={vi.fn()}
      />,
    );
    return { api, release, user: userEvent.setup({ delay: null }) };
  }

  for (const [code, status, message] of [
    ["offline", NEARBY, /LM Studio at 192\.168\.1\.101:1234 didn't answer/],
    ["failed", FAKE_STATUS, /Something went wrong/],
    ["rate-limited", FAKE_STATUS, /Too many messages at once/],
  ] as const) {
    it(`reads the list again after ${code}, showing it loading, then the models`, async () => {
      const { api, release, user } = failing(status, code, [FAKE_MODEL]);
      expect((await screen.findByRole("alert")).textContent).toMatch(message);

      await user.click(screen.getByRole("button", { name: "Try Again" }));
      expect(api.models).toHaveBeenCalledTimes(2);
      // Being read: the shared loading line, and Try Again gone, so it can't be pressed twice.
      expect(screen.getByRole("status")).toBeDefined();
      expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();

      release();
      const list = await screen.findByRole("combobox", { name: "The model that answers" });
      // The focus moves to the list that took Try Again's place.
      await waitFor(() => expect(document.activeElement).toBe(list));
    });
  }

  it("shows the message and Try Again again when the list fails a second time", async () => {
    const { api, release, user } = failing(NEARBY, "offline", "offline");
    await user.click(await screen.findByRole("button", { name: "Try Again" }));
    release();

    const again = await screen.findByRole("button", { name: "Try Again" });
    expect(screen.getByRole("alert").textContent).toMatch(/didn't answer/);
    expect(api.models).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(document.activeElement).toBe(again));
  });

  it("moves the focus to Try Again pressed before the first failure's effects ran (#2716)", async () => {
    const { api, release } = answering("offline", "offline");
    // Pressed between the commit that draws Try Again and its effects. Shown on React 19.3.1: the
    // compiled run (ADR 0010) leaves those effects to the scheduler, so such a press comes first;
    // the uncompiled run flushes them with the commit (a child's update in it is sync), so there
    // this passes either way. A React that flushed them with every commit would make it pass on the
    // old code too.
    const pressed = new Promise<void>((done) => {
      let once = false;
      const committed = () => {
        if (once) return;
        const button = screen.queryByRole("button", { name: "Try Again" });
        if (button === null) return;
        once = true;
        void Promise.resolve().then(() => {
          fireEvent.click(button);
          done();
        });
      };
      render(
        <Profiler id="model-section" onRender={committed}>
          <ModelSection
            opened={OPENING}
            status={NEARBY}
            api={api}
            onStatus={vi.fn()}
            onProviderChanged={vi.fn()}
          />
        </Profiler>,
      );
    });
    await pressed;
    expect(api.models).toHaveBeenCalledTimes(2);
    release();

    const again = await screen.findByRole("button", { name: "Try Again" });
    await waitFor(() => expect(document.activeElement).toBe(again));
  });

  it("leaves the focus where the person put it while the list was read again", async () => {
    const { api, release, user } = failing(NEARBY, "offline", [FAKE_MODEL]);
    await user.click(await screen.findByRole("button", { name: "Try Again" }));
    await user.click(screen.getByText("Advanced"));
    const review = screen.getByRole("checkbox", { name: /Review/ });
    review.focus();
    expect(api.models).toHaveBeenCalledTimes(2);
    release();

    expect(await screen.findByRole("combobox", { name: "The model that answers" })).toBeDefined();
    expect(document.activeElement).toBe(review);
  });

  it("offers Try Again when the list couldn't be asked for at all", async () => {
    // The rejection is logged, as every failed call to main is.
    const logs = watchLogs();
    const { api, release, user } = failing(FAKE_STATUS, "rejected", [FAKE_MODEL]);
    await user.click(await screen.findByRole("button", { name: "Try Again" }));
    release();

    expect(await screen.findByRole("combobox", { name: "The model that answers" })).toBeDefined();
    expect(api.models).toHaveBeenCalledTimes(2);
    logs.stop();
  });

  it("shows no action the panel would offer elsewhere: Settings is where the person is", async () => {
    failing(FAKE_STATUS, "unauthorized");
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't accept the sign-in/);

    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Assistant Settings…" })).toBeNull();
  });
});
