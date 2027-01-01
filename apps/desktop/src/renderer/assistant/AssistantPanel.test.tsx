// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { testComponent } from "@webforge/model/testing";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { openedDialog } from "../shell/opened-dialog.test-helper.js";
import { shown } from "../testing/assistant-panel.test-helper.js";
import {
  earlierTurn,
  FAKE_STATUS,
  type FakeAssistantOptions,
  NEWER_VERSION_STATUS,
  serverStatus,
} from "../testing/fake-assistant.js";
import { sessionWith } from "../testing/fixtures.js";
import { scrolledTo } from "../testing/scrolled-to.js";
import { measuredScrollers } from "../testing/scroller.test-helper.js";
import { atFoot } from "./keep-foot.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the assistant's panel (6.9c)", () => {
  it("says it's loading once its status has taken a second to read (#2009)", async () => {
    vi.useFakeTimers();
    shown({}, (api) => {
      vi.spyOn(api, "status").mockReturnValue(new Promise(() => undefined));
    });
    expect(screen.queryByText("Loading…")).toBeNull();
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("sends nothing before the site's yes, and nothing after a no (AIA-6)", async () => {
    const { send, user } = shown({ siteConsent: { asked: false, allowed: false } });
    const ask = await screen.findByRole("region", { name: /Use the assistant on/ });

    expect(screen.queryByRole("textbox", { name: "Message the assistant" })).toBeNull();
    await user.click(within(ask).getByRole("button", { name: "Not Now" }));
    expect(await screen.findByText(/chose not to use the assistant on this site/)).toBeDefined();
    expect(screen.queryByRole("textbox", { name: "Message the assistant" })).toBeNull();
    expect(send).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Use on This Site" }));
    expect(await screen.findByRole("textbox", { name: "Message the assistant" })).toBeDefined();
  });

  it("stops using the assistant on this site when asked (AIA-6)", async () => {
    const { api, user } = shown();
    const consent = vi.spyOn(api, "setSiteConsent");
    await user.click(await screen.findByRole("button", { name: "Stop Using on This Site" }));

    expect(consent).toHaveBeenCalledWith("site-1", false);
    expect(await screen.findByText(/chose not to use the assistant on this site/)).toBeDefined();
    expect(screen.queryByRole("textbox", { name: "Message the assistant" })).toBeNull();
  });

  const KEPT = "Webforge couldn't keep your answer for this site. Try again.";
  it.each([
    ["Use on This Site", { asked: false, allowed: false }, KEPT],
    ["Not Now", { asked: false, allowed: false }, KEPT],
    ["Use on This Site", { asked: true, allowed: false }, KEPT],
    [
      "Stop Using on This Site",
      { asked: true, allowed: true },
      "Webforge couldn't stop using the assistant on this site, so it's still in use here. Try again.",
    ],
  ] as const)(
    "says where it was given that %s couldn't be kept, until it's given again (#2749)",
    async (name, siteConsent, said) => {
      const { api, user } = shown({ siteConsent });
      const keep = vi.spyOn(api, "setSiteConsent").mockRejectedValueOnce(new Error("disk"));
      const button = await screen.findByRole("button", { name });

      await user.click(button);
      expect((await screen.findByRole("alert")).textContent).toBe(said);
      // Where it was: the same question, its button still there to answer again.
      expect(screen.getByRole("button", { name })).toBe(button);

      await user.click(button);
      await waitFor(() => expect(keep).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    },
  );

  it("says nothing of an answer it couldn't keep once requests go somewhere else (#2749)", async () => {
    const { api, user } = shown({ siteConsent: { asked: false, allowed: false } });
    vi.spyOn(api, "setSiteConsent").mockRejectedValueOnce(new Error("disk"));
    await user.click(await screen.findByRole("button", { name: "Use on This Site" }));
    expect(await screen.findByRole("alert")).toBeDefined();

    // The month's spend: the same question, still not answered.
    const spent = { ...FAKE_STATUS.month, spentUsd: 1 };
    act(() => api.emit({ type: "status", status: { ...FAKE_STATUS, month: spent } }));
    expect(screen.getByRole("alert")).toBeDefined();

    // Another server: the question names it, asked afresh.
    const server = serverStatus("ai.example.org", { enabled: true });
    act(() => api.emit({ type: "status", status: server }));
    expect(await screen.findByText(/sent to ai\.example\.org/)).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens a reply's link through main, as the reply wrote it", async () => {
    const { api, user } = shown({
      reply: { text: "See [our hours](HTTPS://Bakery.example/hours)." },
    });
    const open = vi.spyOn(api, "openLink");
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Hi{Enter}",
    );
    await user.click(await screen.findByRole("link", { name: /our hours/ }));

    expect(open).toHaveBeenCalledWith("site-1", expect.any(String), "HTTPS://Bakery.example/hours");
    expect(await open.mock.results[0]?.value).toEqual({ status: "opened" });
  });

  it("puts an example tried in the box, unsent and focused, and shows the panel (5.21)", async () => {
    const { send, show, tryExample, user } = shown();
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    await user.type(box, "Also this");

    act(() => tryExample("Make the corners rounder."));

    expect(show).toHaveBeenCalledWith("assistant");
    await waitFor(() => expect(document.activeElement).toBe(box));
    // Before what was typed there, which stays.
    expect((box as HTMLTextAreaElement).value).toBe("Make the corners rounder.\n\nAlso this");
    expect(send).not.toHaveBeenCalled();
  });

  it("opens Things You Can Ask from its link (5.21)", async () => {
    const { openExamples, user } = shown();
    await user.click(await screen.findByRole("button", { name: "Things You Can Ask…" }));
    expect(openExamples).toHaveBeenCalledOnce();
  });

  it("keeps an example tried before it's set up behind what it asks first (5.21)", async () => {
    const { show, tryExample } = shown({
      status: { ...FAKE_STATUS, enabled: false, consentVersion: null },
    });
    await screen.findByRole("button", { name: "Set Up the Assistant…" });

    act(() => tryExample("Make the corners rounder."));

    expect(show).toHaveBeenCalledWith("assistant");
    expect(screen.queryByRole("textbox", { name: "Message the assistant" })).toBeNull();
    expect(screen.getByRole("button", { name: "Set Up the Assistant…" })).toBeDefined();
  });

  it("is off until set up in Settings, and asks again when its provider is new", async () => {
    const off = shown({ status: { ...FAKE_STATUS, enabled: false, consentVersion: null } });
    await off.user.click(await screen.findByRole("button", { name: "Set Up the Assistant…" }));
    expect(off.openSettings).toHaveBeenCalledOnce();
    cleanup();

    const moved = shown({
      status: serverStatus("ai.example.org"),
    });
    const enable = vi.spyOn(moved.api, "setEnabled");
    const consent = await openedDialog("Turn On the Assistant?");
    expect(consent.getByText(/server at ai.example.org/)).toBeDefined();
    await moved.user.click(consent.getByRole("button", { name: "Turn On" }));
    expect(enable).toHaveBeenCalledWith(true, FAKE_STATUS.consentVersion);
  });

  it("asks again, saying why, once it reads and writes the site's code (#2171)", async () => {
    const NEW = /can now read and write the code of sections and elements made for your site/;
    const older = { enabled: false, consentVersion: ASSISTANT_CONSENT_VERSION - 1 };
    const { api, user } = shown({ status: { ...FAKE_STATUS, ...older } });
    const enable = vi.spyOn(api, "setEnabled");
    const consent = await openedDialog("Turn On the Assistant?");
    expect(consent.getByText(/the code of sections and elements/)).toBeDefined();
    expect(screen.getByText(NEW)).toBeDefined();
    await user.click(consent.getByRole("button", { name: "Turn On" }));
    expect(enable).toHaveBeenCalledWith(true, ASSISTANT_CONSENT_VERSION);
    cleanup();

    // Somewhere new as well: that's what it says, and the consent names both.
    shown({ status: { ...serverStatus("ai.example.org"), ...older } });
    const both = await openedDialog("Turn On the Assistant?");
    expect(both.getByText(/server at ai.example.org/)).toBeDefined();
    expect(both.getByText(/the code of sections and elements/)).toBeDefined();
    expect(screen.queryByText(NEW)).toBeNull();
    expect(screen.getByText(/somewhere new/)).toBeDefined();
  });

  describe("new code to keep, under the reply that wrote it (#2169)", () => {
    const KEEP =
      "Keep the new code in “Price card” before you publish, or it's left off your website.";
    const card = testComponent("pricecard0000000", { label: "Price card", place: "section" });
    /** A reply that changed `card`, which the site has on its home page if `used`. */
    async function changed(used: boolean) {
      const session = sessionWith();
      session.history.run("Changed", (site) => {
        site.components[card.id] = card;
        if (used) {
          site.pages[site.homePageId]?.doc.content.push({ type: card.type, props: { id: "card" } });
        }
      });
      const made = shown(
        {
          reply: {
            text: "Done.",
            steps: [{ entryId: "e1", label: "Changed", component: card.type }],
            costUsd: null,
          },
        },
        undefined,
        session,
      );
      act(() => made.untrustedComponents.setState(new Set([card.id]), true));
      await made.user.type(
        await screen.findByRole("textbox", { name: "Message the assistant" }),
        "Change it{Enter}",
      );
      await screen.findByText("Done.");
      // Once the reply has ended, which is when what's to keep is said.
      await screen.findByRole("button", { name: "Keep" });
      return made;
    }

    it("is said until the person keeps it, whatever they do with the reply's changes", async () => {
      const { user, untrustedComponents } = await changed(true);
      expect(await screen.findByText(KEEP)).toBeDefined();
      await user.click(screen.getByRole("button", { name: "Keep" }));
      expect(screen.getByText(KEEP)).toBeDefined();
      act(() => untrustedComponents.setState(new Set(), true));
      expect(screen.queryByText(KEEP)).toBeNull();
    });

    it("offers the review of one an AI wrote, on a page or not, until it's kept (#2170)", async () => {
      for (const used of [true, false]) {
        const { user, session, untrustedComponents, reviewComponent } = await changed(used);
        // Its code came from somewhere else: there's nothing to review.
        expect(screen.queryByRole("button", { name: "Review “Price card”…" })).toBeNull();
        // As an AI's change does it: the site, then the note of who wrote it, before anything's drawn.
        act(() => {
          const newer = { ...card, source: "an AI's code" };
          session.history.run("Changed", (site) => {
            site.components[card.id] = newer;
          });
          session.writtenCode.add({ component: newer, losing: [], by: { app: "Assistant" } });
        });
        await user.click(screen.getByRole("button", { name: "Review “Price card”…" }));
        expect(reviewComponent).toHaveBeenCalledExactlyOnceWith(card.id);
        act(() => untrustedComponents.setState(new Set(), true));
        expect(screen.queryByRole("button", { name: "Review “Price card”…" })).toBeNull();
        cleanup();
      }
    });

    it("is under the last reply that wrote it alone", async () => {
      const { user } = await changed(true);
      await user.type(
        screen.getByRole("textbox", { name: "Message the assistant" }),
        "Again{Enter}",
      );
      await vi.waitFor(() => expect(screen.getAllByText("Done.")).toHaveLength(2));
      await vi.waitFor(() =>
        expect(screen.getAllByRole("button", { name: "Keep" })).toHaveLength(2),
      );
      expect(screen.getAllByText(KEEP)).toHaveLength(1);
    });

    it("stays where it was when a later reply that changed it fails (#3222)", async () => {
      const { user, api, session, untrustedComponents } = await changed(true);
      session.writtenCode.add({ component: card, losing: [], by: { app: "Assistant" } });
      act(() => untrustedComponents.setState(new Set([card.id]), true));
      vi.spyOn(api, "send").mockImplementationOnce(async (site) => {
        const replyId = crypto.randomUUID();
        const steps = [{ entryId: "e2", label: "Changed", component: card.type }];
        setTimeout(() =>
          api.emit({ session: site, type: "reply-failed", replyId, error: "offline", steps }),
        );
        return { status: "sending", replyId };
      });
      await user.type(
        screen.getByRole("textbox", { name: "Message the assistant" }),
        "Again{Enter}",
      );
      await screen.findByText(/^Again$/);
      await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
      expect(screen.getByText(KEEP)).toBeDefined();
      expect(screen.getByRole("button", { name: "Review “Price card”…" })).toBeDefined();
    });

    it("isn't said of one that's on no page", async () => {
      await changed(false);
      expect(screen.queryByText(KEEP)).toBeNull();
    });
  });

  describe("a Turn On main couldn't do (#2754)", () => {
    const NOT_ON = "Webforge couldn't turn the assistant on. Try again.";
    /** The panel asking again for a server, with Turn On pressed and failed. */
    async function failed() {
      const { api, user } = shown({ status: serverStatus("ai.example.org") });
      const enable = vi.spyOn(api, "setEnabled").mockRejectedValueOnce(new Error("disk"));
      const consent = await openedDialog("Turn On the Assistant?");
      await user.click(consent.getByRole("button", { name: "Turn On" }));
      expect((await screen.findByRole("alert")).textContent).toBe(NOT_ON);
      // The question gave way to it, so the panel can be read and used.
      expect(screen.queryByRole("dialog")).toBeNull();
      return { api, user, enable };
    }

    it("says so, and Turn On asks and tries again, taking it away", async () => {
      const { user, enable } = await failed();
      const again = Promise.withResolvers<typeof FAKE_STATUS>();
      enable.mockReturnValueOnce(again.promise);
      await user.click(screen.getByRole("button", { name: "Turn On" }));
      const consent = await openedDialog("Turn On the Assistant?");
      await user.click(consent.getByRole("button", { name: "Turn On" }));
      expect(screen.queryByText(NOT_ON)).toBeNull();
      await act(async () => again.reject(new Error("disk")));
      expect(screen.getByRole("alert").textContent).toBe(NOT_ON);
    });

    it("says no more of it once the assistant has been on", async () => {
      const { api } = await failed();
      const status = serverStatus("ai.example.org");
      act(() => api.emit({ type: "status", status: { ...status, enabled: true } }));
      act(() => api.emit({ type: "status", status }));
      expect(screen.getByRole("button", { name: "Turn On" })).toBeDefined();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says no more of it once requests would go somewhere else", async () => {
      const { api } = await failed();
      act(() => api.emit({ type: "status", status: serverStatus("other.example.org") }));
      expect(screen.queryByRole("alert")).toBeNull();
      act(() => api.emit({ type: "status", status: serverStatus("ai.example.org") }));
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it("leads to Settings where a newer version's provider was chosen, asking no consent (6.37a)", async () => {
    const { openSettings, user } = shown({ status: NEWER_VERSION_STATUS });
    await screen.findByText(/^The provider chosen before needs a newer version/);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Set Up the Assistant…" }));
    expect(openSettings).toHaveBeenCalledOnce();
  });

  it("sends a message with what's selected, and undoes its changes from the review card", async () => {
    const options: FakeAssistantOptions = {
      reply: () => ({
        text: "Done.",
        steps: [{ entryId: entry, label: "AI (Assistant): Edited Hero text" }],
      }),
    };
    let entry = "";
    const { send, session, user } = shown(options);
    session.history.run("AI (Assistant): Edited Hero text", (site) => {
      site.settings.general.name = "Changed";
    });
    entry = session.history.entries()[0]?.id ?? "";

    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    await user.type(box, "Shorten the title{Enter}");
    expect(send).toHaveBeenCalledWith("site-1", "Shorten the title", {
      pageId: session.ui.getState().pageId,
    });
    const card = within(await screen.findByRole("region", { name: "This reply made 1 change" }));

    await user.click(card.getByRole("button", { name: "Undo These Changes" }));
    await waitFor(() => expect(session.history.state.getState().cursor).toBe(0));
    expect(card.getByRole("status").textContent).toMatch(/These changes are undone/);
  });

  it("says why New Conversation is off before anything is said, and not after (#1677)", async () => {
    const { user } = shown();
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    const fresh = screen.getByRole("button", { name: "New Conversation" });
    expect(fresh.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(fresh)).toBe("This conversation is new already.");

    await user.type(box, "Hi{Enter}");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "New Conversation" }).getAttribute("aria-disabled"),
      ).toBe("false"),
    );
    expect(describedText(screen.getByRole("button", { name: "New Conversation" }))).toBe("");
  });

  it("says why a message wasn't sent, and keeps it to send again (#1000 review)", async () => {
    const { user } = shown({ reply: { refuse: "limit-reached" } });
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    await user.type(box, "Hi{Enter}");

    expect((await screen.findByRole("alert")).textContent).toMatch(/This month's limit is reached/);
    expect((box as HTMLTextAreaElement).value).toBe("Hi");
  });

  it("sends nothing on the Enter that confirms a composed word (#1000 review)", async () => {
    const { send } = shown();
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    fireEvent.change(box, { target: { value: "日本" } });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });

    expect(send).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(send).toHaveBeenCalledOnce();
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(""));
  });
});

describe("what the person can do about an error (5.20, OL-5)", () => {
  /** Sends `text` from the box. */
  async function sent(user: ReturnType<typeof userEvent.setup>, text: string) {
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      `${text}{Enter}`,
    );
  }

  it("sends a failed reply's message again with Try Again, from the last reply only", async () => {
    const { send, user } = shown({ reply: { text: "Working on it", fail: "offline" } });
    await sent(user, "Say we open on Saturdays");
    await user.click(await screen.findByRole("button", { name: "Try Again" }));

    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map((call) => call[1])).toEqual([
      "Say we open on Saturdays",
      "Say we open on Saturdays",
    ]);
    // The second failed too: one Try Again, under it, none under the first.
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getAllByRole("button", { name: "Try Again" })).toHaveLength(1);
  });

  it("offers no Try Again for a reply that changed the site before it failed", async () => {
    const { send, user } = shown({
      reply: {
        text: "Adding your testimonials",
        steps: [
          {
            entryId: "e1",
            label: "AI (Assistant): Added Testimonials",
            target: { pageId: "home" },
          },
        ],
        fail: "offline",
      },
    });
    await sent(user, "Add three testimonials");

    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't be reached/);
    // Sent again, the message would add a second Testimonials section.
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(send).toHaveBeenCalledOnce();
  });

  it("opens Assistant Settings for a refusal it can fix there, keeping the message", async () => {
    const { openSettings, user } = shown({ reply: { refuse: "not-signed-in" } });
    await sent(user, "Hi");
    await user.click(await screen.findByRole("button", { name: "Assistant Settings…" }));

    expect(openSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
  });

  it("sends a refused message again with Try Again, from the box", async () => {
    const { send, user } = shown({ reply: { refuse: "failed" } });
    await sent(user, "Hi");
    await user.click(await screen.findByRole("button", { name: "Try Again" }));

    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1]?.[1]).toBe("Hi");
  });

  it("opens OpenRouter's page for credit when its account has run out", async () => {
    const { openCredits, user } = shown({ reply: { fail: "no-credit" } });
    await sent(user, "Hi");
    await user.click(await screen.findByRole("button", { name: "Add Credit on OpenRouter" }));

    expect(openCredits).toHaveBeenCalledOnce();
  });

  it("words another server's out of credit as its own, with no OpenRouter button", async () => {
    const { user } = shown({
      reply: { fail: "no-credit" },
      status: {
        provider: {
          kind: "server",
          baseUrl: "https://ai.example.com/v1",
          hasKey: true,
          onLocalNetwork: false,
        },
      },
    });
    await sent(user, "Hi");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server says your account has run out of credit. Add credit with the server's provider, then try again.",
    );
    expect(screen.queryByRole("button", { name: "Add Credit on OpenRouter" })).toBeNull();
  });

  it("offers nothing where the panel already does: busy has its Stop", async () => {
    const { user } = shown({ reply: { refuse: "busy" } });
    await sent(user, "Hi");

    expect((await screen.findByRole("alert")).textContent).toMatch(/still replying/);
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Assistant Settings…" })).toBeNull();
  });
});

describe("a message typed while a reply runs (5.19, OL-4)", () => {
  it("is held above the box, sent when the reply finishes, and can be taken back or removed", async () => {
    const { send, user } = shown({ delayMs: 30 });
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    await user.type(box, "Say we open on Saturdays{Enter}");
    await screen.findByRole("button", { name: "Stop" });

    // Typed during the reply: held, not sent, and the box is free again.
    await user.type(box, "And on Sundays");
    await user.click(screen.getByRole("button", { name: "Send After This Reply" }));
    const waiting = screen.getByRole("region", { name: "Message waiting to send" });
    expect(within(waiting).getByText("And on Sundays")).toBeDefined();
    expect((box as HTMLTextAreaElement).value).toBe("");

    // Taken back to edit: in the box, no longer waiting.
    await user.click(within(waiting).getByRole("button", { name: "Edit" }));
    expect((box as HTMLTextAreaElement).value).toBe("And on Sundays");
    expect(screen.queryByRole("region", { name: "Message waiting to send" })).toBeNull();

    // Held again, and sent by itself once the reply has finished.
    await user.click(screen.getByRole("button", { name: "Send After This Reply" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenLastCalledWith("site-1", "And on Sundays", expect.anything());
  });
});

describe("a question before acting (5.16, OL-1)", () => {
  const ASKING: FakeAssistantOptions["reply"] = {
    text: "Before I change anything:",
    question: {
      question: "Which look would you like?",
      answers: ["Calm and modern", "Bold and bright", "Classic"],
    },
    steps: [
      {
        entryId: "fake-entry-1",
        label: "AI (Assistant): Edited theme",
        target: { pageId: "home" },
      },
    ],
  };

  it("asks with one-tap answers, the recommended one first, and goes on with the one chosen", async () => {
    const { api, user } = shown({ reply: ASKING });
    const answer = vi.spyOn(api, "answer");
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Make it look more professional{Enter}",
    );

    const card = await screen.findByRole("region", { name: /The assistant asks/ });
    expect(within(card).getByText("Which look would you like?")).toBeDefined();
    // Said once to a screen reader, outside the conversation, which is busy while it runs.
    expect(screen.getByRole("status", { name: "" }).textContent).toBe(
      "The assistant asks: Which look would you like?",
    );
    const answers = within(card).getAllByRole("button");
    expect(answers.map((button) => button.textContent)).toEqual([
      "Calm and modernRecommended",
      "Bold and bright",
      "Classic",
    ]);
    // Nothing changes while it waits.
    expect(screen.queryByRole("list", { name: "Changes" })).toBeNull();

    await user.type(
      within(card).getByRole("textbox", { name: "Add a note (optional)" }),
      "Keep the logo",
    );
    await user.click(answers[1] as HTMLElement);

    expect(answer).toHaveBeenCalledWith("site-1", expect.any(String), "question-1", {
      answer: "Bold and bright",
      note: "Keep the logo",
    });
    // The same reply goes on, and the card keeps the answer given.
    expect(await screen.findByText("This reply made 1 change")).toBeDefined();
    expect(within(card).getByText("Bold and bright")).toBeDefined();
    expect(within(card).getByText("Keep the logo")).toBeDefined();
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("takes a message typed in the box as the answer, and works by keyboard alone", async () => {
    const { api, send, user } = shown({ reply: ASKING });
    const answer = vi.spyOn(api, "answer");
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    await user.type(box, "Make it look more professional{Enter}");
    const card = await screen.findByRole("region", { name: /The assistant asks/ });

    expect(screen.getByRole("button", { name: "Send as Your Answer" })).toBeDefined();
    // A note written on the card goes with the answer typed in the box (PR 1332's review).
    await user.type(
      within(card).getByRole("textbox", { name: "Add a note (optional)" }),
      "Keep the logo",
    );
    await user.type(box, "Something friendly, with green{Enter}");

    expect(answer).toHaveBeenCalledWith("site-1", expect.any(String), "question-1", {
      answer: "Something friendly, with green",
      note: "Keep the logo",
    });
    expect(send).toHaveBeenCalledOnce();
    await screen.findByText("This reply made 1 change");
    expect((box as HTMLTextAreaElement).value).toBe("");
  });

  it("chooses an answer from the keyboard: Tab between the answers and the note, then Enter", async () => {
    const { api, user } = shown({ reply: ASKING });
    const answer = vi.spyOn(api, "answer");
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Make it look more professional{Enter}",
    );
    const card = await screen.findByRole("region", { name: /The assistant asks/ });
    const [recommended, , classic] = within(card).getAllByRole("button");
    const note = within(card).getByRole("textbox", { name: "Add a note (optional)" });
    recommended?.focus();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(classic);
    await user.tab();
    expect(document.activeElement).toBe(note);
    await user.keyboard("Plain fonts");
    await user.tab({ shift: true });
    await user.keyboard("{Enter}");

    expect(answer).toHaveBeenCalledWith("site-1", expect.any(String), "question-1", {
      answer: "Classic",
      note: "Plain fonts",
    });
  });

  it("says a question wasn't answered once Stop ends the reply", async () => {
    const { user } = shown({ reply: ASKING });
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Make it look more professional{Enter}",
    );
    const card = await screen.findByRole("region", { name: /The assistant asks/ });
    await user.click(screen.getByRole("button", { name: "Stop" }));

    expect(await within(card).findByText("Not answered.")).toBeDefined();
    expect(within(card).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Send" })).toBeDefined();
  });
});

describe("what to ask next (5.17, OL-2)", () => {
  const NEXT = ["Add our opening hours", "Make the welcome friendlier"];
  /** Replies that change the site, the first offering what to ask next. */
  const changing = (): FakeAssistantOptions => {
    let replies = 0;
    return {
      reply: () => {
        replies += 1;
        return {
          text: "Done.",
          steps: [{ entryId: `h${replies}`, label: "AI (Assistant): Edited Hero text" }],
          ...(replies === 1 ? { suggestions: NEXT } : {}),
        };
      },
    };
  };

  it("offers them under the review card, sends one tapped, and they go", async () => {
    const { send, user } = shown(changing());
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Shorten the title{Enter}",
    );
    const next = within(await screen.findByRole("region", { name: "You could ask next" }));
    expect(next.getAllByRole("button").map((button) => button.textContent)).toEqual(NEXT);
    // Under the review card.
    const card = screen.getByRole("region", { name: "This reply made 1 change" });
    expect(
      card.compareDocumentPosition(screen.getByRole("region", { name: "You could ask next" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(next.getByRole("button", { name: "Ask “Add our opening hours”" }));
    expect(send).toHaveBeenLastCalledWith("site-1", "Add our opening hours", expect.anything());
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "You could ask next" })).toBeNull(),
    );
  });

  it("goes once the person sends anything, and stays after Keep", async () => {
    const { user } = shown(changing());
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    await user.type(box, "Shorten the title{Enter}");
    await screen.findByRole("region", { name: "You could ask next" });
    await user.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByRole("region", { name: "You could ask next" })).toBeDefined();

    await user.type(box, "Something else{Enter}");
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "You could ask next" })).toBeNull(),
    );
  });

  it("works by keyboard alone: Tab to a suggestion, Enter sends it", async () => {
    const { send, user } = shown(changing());
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Shorten the title{Enter}",
    );
    const first = within(
      await screen.findByRole("region", { name: "You could ask next" }),
    ).getByRole("button", { name: "Ask “Add our opening hours”" });
    first.focus();
    await user.keyboard("{Tab}");
    expect(document.activeElement?.textContent).toBe("Make the welcome friendlier");
    await user.keyboard("{Enter}");
    expect(send).toHaveBeenLastCalledWith(
      "site-1",
      "Make the welcome friendlier",
      expect.anything(),
    );
  });

  it("waits while its changes are held, then offers them once applied, never once discarded (PR 1342's review)", async () => {
    const REPLY = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
    const held = [{ label: "AI (Assistant): Edited Hero text", target: { pageId: "home" } }];
    const holding = async () => {
      const { api } = shown();
      await screen.findByRole("textbox", { name: "Message the assistant" });
      act(() => {
        api.emit({ session: "site-1", type: "reply-started", replyId: REPLY, model: "m" });
        api.emit({
          session: "site-1",
          type: "reply-done",
          replyId: REPLY,
          stop: "end",
          costUsd: 0.1,
          month: { spentUsd: 0.1, limitUsd: 5 },
          steps: [],
          links: [],
          held,
          suggestions: NEXT,
        });
      });
      await screen.findByRole("button", { name: "Apply Changes" });
      expect(screen.queryByRole("region", { name: "You could ask next" })).toBeNull();
      return api;
    };
    const settled = (state: "applied" | "discarded") => ({
      session: "site-1",
      type: "held" as const,
      replyId: REPLY,
      state,
      steps:
        state === "applied" ? [{ entryId: "e1", label: "AI (Assistant): Edited Hero text" }] : [],
      refused: [],
    });

    const applied = await holding();
    act(() => applied.emit(settled("applied")));
    expect(await screen.findByRole("region", { name: "You could ask next" })).toBeDefined();
    cleanup();

    const discarded = await holding();
    act(() => discarded.emit(settled("discarded")));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Apply Changes" })).toBeNull());
    expect(screen.queryByRole("region", { name: "You could ask next" })).toBeNull();
  });

  it("offers none after a reply that changed nothing", async () => {
    const { user } = shown({ reply: { text: "It already says that.", suggestions: NEXT } });
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Shorten the title{Enter}",
    );
    await screen.findByText("It already says that.");
    expect(screen.queryByRole("region", { name: "You could ask next" })).toBeNull();
  });
});

describe("the conversation following a reply (#2663)", () => {
  /** A reply long enough to run past the conversation's foot. */
  const LONG = Array.from({ length: 10 }, (_, index) => `Sentence ${index + 1}.`).join(" ");

  /** The conversation as drawn now: the log, and its scroller. */
  const conversationShown = async () => {
    const log = await screen.findByRole("log", { name: "Conversation with the assistant" });
    const conversation = log.parentElement;
    if (conversation === null) throw new Error("the conversation isn't drawn");
    return { log, conversation };
  };

  /**
   * The panel with `options`, its conversation (the log's scroller) 100 px tall from its first
   * drawing and holding a pixel per letter of what it shows; and how to send from its box.
   */
  function measured(options: FakeAssistantOptions) {
    measuredScrollers(
      (element) => element.firstElementChild?.getAttribute("role") === "log",
      (element) => ({ scrollHeight: (element.textContent ?? "").length, clientHeight: 100 }),
    );
    const result = shown(options);
    /** Sends `message` from the box. */
    const sent = async (message: string) => {
      const box = await screen.findByRole("textbox", { name: "Message the assistant" });
      await result.user.type(box, `${message}{Enter}`);
    };
    /** Sends `message`, and waits for its reply to be written whole. */
    const replied = async (message: string) => {
      await sent(message);
      const { log } = await conversationShown();
      await waitFor(() => expect(log.getAttribute("aria-busy")).toBe("true"));
      await waitFor(() => expect(log.getAttribute("aria-busy")).toBe("false"));
    };
    return { ...result, sent, replied };
  }

  /** The panel with a first reply, already longer than the conversation. */
  async function conversing() {
    const result = measured({ reply: { text: LONG } });
    await result.replied("Hi");
    const { conversation } = await conversationShown();
    return { ...result, conversation };
  }

  it("follows a reply as it's written while the person is at its end", async () => {
    const { conversation, replied } = await conversing();
    scrolledTo(conversation, conversation.scrollHeight);
    const before = conversation.scrollTop;
    await replied("Tell me more");
    expect(conversation.scrollTop).toBeGreaterThan(before + 50);
    expect(atFoot(conversation)).toBe(true);
  });

  it("leaves the person's place alone once they've scrolled up, and follows again at its end", async () => {
    const { conversation, replied } = await conversing();
    scrolledTo(conversation, 0);
    await replied("Tell me more");
    expect(conversation.scrollTop).toBe(0);

    scrolledTo(conversation, conversation.scrollHeight);
    await replied("And more");
    expect(atFoot(conversation)).toBe(true);
  });

  it("starts at its end when drawn on a conversation held from before", async () => {
    measured({ conversation: [earlierTurn("Hi", LONG), earlierTurn("Tell me more", LONG)] });
    const { conversation } = await conversationShown();
    expect(conversation.scrollHeight).toBeGreaterThan(conversation.clientHeight + 100);
    expect(atFoot(conversation)).toBe(true);
  });

  it("starts at its end when drawn again, as its tab switched back to is, after a scroll up", async () => {
    const { showAgain } = measured({ conversation: [earlierTurn("Hi", LONG)] });
    const before = (await conversationShown()).conversation;
    scrolledTo(before, 0);
    showAgain();
    const { conversation } = await conversationShown();
    expect(conversation).not.toBe(before);
    expect(atFoot(conversation)).toBe(true);
  });

  it("drawn again while a reply is written, follows it on from its end", async () => {
    const { sent, showAgain } = measured({
      conversation: [earlierTurn("Hi", LONG)],
      reply: { text: LONG },
      delayMs: 20,
    });
    await sent("Tell me more");
    const before = await conversationShown();
    await waitFor(() => expect(before.log.getAttribute("aria-busy")).toBe("true"));
    showAgain();
    const { log, conversation } = await conversationShown();
    // Drawn again mid-reply: what's left of it is still to come.
    expect(log.getAttribute("aria-busy")).toBe("true");
    const drawnAt = conversation.scrollHeight;
    await waitFor(() => expect(conversation.scrollHeight).toBeGreaterThan(drawnAt + 20));
    expect(atFoot(conversation)).toBe(true);
    await waitFor(() => expect(log.getAttribute("aria-busy")).toBe("false"));
    expect(atFoot(conversation)).toBe(true);
  });
});
