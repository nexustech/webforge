// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "@webforge/editor-ui";
import type { RewriteAnswer, RewriteRequest, TextRewriter } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { siteLibrary } from "@webforge/site-components";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftResult } from "../../shared/ipc/assistant.js";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession } from "../editor/editor-session.js";
import {
  createFakeAssistant,
  FAKE_STATUS,
  type FakeAssistantOptions,
} from "../testing/fake-assistant.js";
import { RewriteHost } from "./RewriteHost.js";

afterEach(cleanup);

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";

const REQUEST: RewriteRequest = {
  how: "shorter",
  text: "We are open every single day from nine in the morning.",
  losesFormatting: () => false,
  at: { nodeId: "text-1", field: "text" },
};

const draftOf = (text: string): DraftResult => ({ status: "ok", texts: [text], costUsd: 0.001 });

function setUp(options: FakeAssistantOptions = {}) {
  const session = createEditorSession(() => siteLibrary, starterSite());
  const engine = createFakeEngine();
  const api = createFakeAssistant({ delayMs: 0, ...options });
  const draft = vi.spyOn(api, "draft");
  const copyText = vi.fn(async (_text: string): Promise<unknown> => null);
  render(
    <>
      <RewriteHost
        session={session}
        engine={engine}
        api={api}
        sessionId={SESSION}
        copyText={copyText}
      />
      <Toaster theme="light" />
    </>,
  );
  /** The rewriter the toolbar has now, if any. */
  const rewriter = () =>
    vi.mocked(engine.setTextRewriter).mock.calls.at(-1)?.[0] as TextRewriter | null | undefined;
  /** Asks as the toolbar's Rewrite menu does, once the assistant's status has come. */
  const ask = async (request: RewriteRequest = REQUEST) => {
    await waitFor(() => expect(rewriter()).toBeTypeOf("function"));
    let answer: Promise<RewriteAnswer | undefined> = Promise.resolve(undefined);
    act(() => {
      answer = (rewriter() as TextRewriter)(request);
    });
    return answer;
  };
  return {
    session,
    engine,
    api,
    copyText,
    draft,
    rewriter,
    ask,
    user: userEvent.setup({ delay: null }),
  };
}

describe("rewriting selected text with the assistant (G25a, #873)", () => {
  it("gives the toolbar a Rewrite menu only while the assistant is on", async () => {
    const { api, rewriter } = setUp({ status: { enabled: false } });
    // The status has come, and the assistant is off: no menu.
    await act(async () => {
      await api.status();
    });
    expect(rewriter()).toBeUndefined();

    act(() => api.emit({ type: "status", status: FAKE_STATUS }));
    await waitFor(() => expect(rewriter()).toBeTypeOf("function"));
    act(() => api.emit({ type: "status", status: { ...FAKE_STATUS, enabled: false } }));
    await waitFor(() => expect(rewriter()).toBeNull());
  });

  it("shows the suggestion beside the text, and uses it only when asked", async () => {
    const { ask, draft, user } = setUp({ draft: draftOf("Open daily from 9am.") });
    const answer = ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText("Open daily from 9am.");
    within(dialog).getByText(REQUEST.text);
    expect(draft).toHaveBeenCalledWith(
      SESSION,
      { kind: "rewrite", how: "shorter", text: REQUEST.text },
      expect.any(String),
    );

    await user.click(within(dialog).getByRole("button", { name: "Use This" }));
    expect(await answer).toMatchObject({ text: "Open daily from 9am." });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the next change for the assistant only once the rewrite goes in (#1049's review)", async () => {
    const { ask, session, user } = setUp({ draft: draftOf("Open daily from 9am.") });
    const edit = (name: string) =>
      session.edit("props", "Changed site settings", (draft) => {
        draft.settings.general.name = name;
      });
    const labels = () => session.history.entries().map((entry) => entry.label);

    // The text changed while the person read the suggestion: the toolbar doesn't apply it, and
    // the person's next change keeps its own name.
    const declined = ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await user.click(await within(dialog).findByRole("button", { name: "Use This" }));
    expect((await declined)?.applying).toBeTypeOf("function");
    edit("Rise");
    await Promise.resolve();
    expect(labels()).toEqual(["Changed site settings"]);

    // It goes in: the change it makes is the assistant's.
    const applied = ask();
    await user.click(
      await within(await screen.findByRole("dialog")).findByRole("button", { name: "Use This" }),
    );
    (await applied)?.applying?.();
    edit("Rise Bakery");
    await Promise.resolve();
    expect(labels()).toEqual(["Changed site settings", "AI (Assistant): Changed site settings"]);
  });

  it("opens on Cancel, not on the text to be read", async () => {
    const { ask } = setUp({ delayMs: 60_000 });
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
  });

  it("has the keyboard reach a text and a suggestion too long for their boxes", async () => {
    const { ask, user } = setUp({ draft: draftOf("Open daily.") });
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    const suggestion = await within(dialog).findByText("Open daily.");
    act(() => within(dialog).getByText(REQUEST.text).focus());
    await user.tab();
    expect(document.activeElement).toBe(suggestion);
  });

  it("leaves the text as it is on Cancel", async () => {
    const { ask, user } = setUp();
    const answer = ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(await answer).toBeUndefined();
  });

  it("says why there's no suggestion, and Try Again asks again", async () => {
    const answers = [{ status: "no-credit" } as const, draftOf("Open daily.")];
    const { ask, user } = setUp({ draft: () => answers.shift() ?? draftOf("Again.") });
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText(
      "Your OpenRouter account has run out of credit. Add credit on OpenRouter, then try again.",
    );
    expect(within(dialog).queryByRole("button", { name: "Use This" })).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Try Again" }));
    await within(dialog).findByText("Open daily.");
  });

  it("words another server's refusal as the server's, not OpenRouter's (5.20)", async () => {
    const { ask } = setUp({
      status: {
        provider: {
          kind: "server",
          baseUrl: "https://ai.example.com/v1",
          hasKey: true,
          onLocalNetwork: false,
        },
      },
      draft: () => ({ status: "unauthorized" }),
    });
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText(
      "The server didn't accept your key. Check it in Settings › Assistant.",
    );
  });

  it("asks this site's question first, and drafts once the person says yes", async () => {
    const { ask, draft, user } = setUp({
      siteConsent: { asked: false, allowed: false },
      draft: draftOf("Open daily."),
    });
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText(/^Use the assistant on /);
    expect(draft).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Use on This Site" }));
    await within(dialog).findByText("Open daily.");
  });

  it("shows nothing from a failed site answer in the next opening (#2582)", async () => {
    const { api, ask, draft, user } = setUp({ siteConsent: { asked: false, allowed: false } });
    const save = Promise.withResolvers<null>();
    vi.spyOn(api, "setSiteConsent").mockReturnValueOnce(save.promise);
    void ask();
    const first = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await user.click(await within(first).findByRole("button", { name: "Use on This Site" }));
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    void ask();
    const next = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(next).findByText(/^Use the assistant on /);
    await act(async () => save.reject(new Error("The settings couldn't be saved")));
    expect(within(next).queryByText("Something went wrong. Try again.")).toBeNull();
    within(next).getByText(/^Use the assistant on /);
    expect(draft).not.toHaveBeenCalled();
  });

  it("asks this site's question again on Try Again when its answer wasn't kept (#2738)", async () => {
    const { api, ask, draft, user } = setUp({ siteConsent: { asked: false, allowed: false } });
    vi.spyOn(api, "setSiteConsent").mockRejectedValueOnce(
      new Error("The settings couldn't be saved"),
    );
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await user.click(await within(dialog).findByRole("button", { name: "Use on This Site" }));
    await within(dialog).findByText("Something went wrong. Try again.");

    await user.click(within(dialog).getByRole("button", { name: "Try Again" }));
    // The question, not a pointer to Settings, which has no answer for a site.
    await within(dialog).findByText(/^Use the assistant on /);
    expect(within(dialog).queryByText(/Settings › Assistant/)).toBeNull();
    expect(draft).not.toHaveBeenCalled();
  });

  it("sends nothing for a site the person said no to, or for too much text", async () => {
    const { ask, draft } = setUp({ siteConsent: { asked: true, allowed: false } });
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText("You chose not to use the assistant on this site.");

    expect(draft).not.toHaveBeenCalled();
  });

  it("asks the question again on Try Again after a no, and not by itself when reopened (#3212)", async () => {
    const { ask, draft, user } = setUp({
      siteConsent: { asked: true, allowed: false },
      draft: draftOf("Open daily."),
    });
    const no = "You chose not to use the assistant on this site.";
    void ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText(no);
    await user.click(within(dialog).getByRole("button", { name: "Try Again" }));
    await within(dialog).findByText(/^Use the assistant on /);
    await user.click(within(dialog).getByRole("button", { name: "Not Now" }));
    await within(dialog).findByText(no);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    void ask();
    const next = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(next).findByText(no);
    await user.click(within(next).getByRole("button", { name: "Try Again" }));
    const allow = await within(next).findByRole("button", { name: "Use on This Site" });
    expect(draft).not.toHaveBeenCalled();
    await user.click(allow);
    await within(next).findByText("Open daily.");
  });

  it("takes a double-click's second click on Try Again for no answer to the question (#3212)", async () => {
    const { api, ask, draft, user } = setUp({ siteConsent: { asked: true, allowed: false } });
    const answer = vi.spyOn(api, "setSiteConsent");
    void ask();
    const dialog = within(await screen.findByRole("dialog", { name: "Rewrite Text" }));
    await user.click(await dialog.findByRole("button", { name: "Try Again" }));
    const allow = await dialog.findByRole("button", { name: "Use on This Site" });
    fireEvent.click(allow, { detail: 2 });
    expect(answer).not.toHaveBeenCalled();
    expect(draft).not.toHaveBeenCalled();
    fireEvent.click(allow, { detail: 1 });
    await waitFor(() => expect(answer).toHaveBeenCalledWith(SESSION, true));
  });

  it("sends nothing for more text than a draft takes", async () => {
    const { ask, draft } = setUp();
    void ask({ ...REQUEST, text: "x".repeat(4001) });
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText(/^Select less text/);
    expect(draft).not.toHaveBeenCalled();
  });

  it("says formatting may not be kept only of a suggestion that loses some (#3111)", async () => {
    const answers = [draftOf("Open daily."), draftOf("Open\n\ndaily.")];
    const { ask, user } = setUp({ draft: () => answers.shift() ?? draftOf("Again.") });
    void ask({ ...REQUEST, losesFormatting: (text) => !text.includes("\n") });
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await within(dialog).findByText(t("assistant.rewrite.formatting"));
    await user.click(within(dialog).getByRole("button", { name: "Try Again" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("region", { name: "Suggestion" }).textContent).toContain(
        "Open\n\ndaily.",
      ),
    );
    expect(within(dialog).queryByText(t("assistant.rewrite.formatting"))).toBeNull();
  });

  it("keeps a suggestion that didn't go in until it's copied (#3104)", async () => {
    const { ask, copyText, user } = setUp({ draft: draftOf("Open daily.") });
    copyText.mockRejectedValueOnce(new Error("The clipboard is busy"));
    const answer = ask();
    const dialog = await screen.findByRole("dialog", { name: "Rewrite Text" });
    await user.click(await within(dialog).findByRole("button", { name: "Use This" }));
    const answered = await answer;
    act(() => answered?.changed?.());
    await screen.findByText(t("assistant.rewrite.textChanged"));

    await user.click(screen.getByRole("button", { name: "Copy Suggestion" }));
    await screen.findByText(t("assistant.rewrite.copyFailed"));
    // The click didn't close it: it isn't on its way out.
    const notice = screen.getByText(t("assistant.rewrite.textChanged"));
    expect(notice.closest("[data-sonner-toast]")?.getAttribute("data-removed")).toBe("false");
    await user.click(screen.getByRole("button", { name: "Copy Suggestion" }));
    await screen.findByText(t("assistant.rewrite.copied"));
    expect(copyText.mock.calls).toEqual([["Open daily."], ["Open daily."]]);
    await waitFor(() => expect(screen.queryByText(t("assistant.rewrite.textChanged"))).toBeNull());
  });
});
