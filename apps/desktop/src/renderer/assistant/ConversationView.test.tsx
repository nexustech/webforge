// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationView, type TurnView } from "./ConversationView.js";

afterEach(cleanup);

const turn = (over: Partial<TurnView> = {}): TurnView => ({
  replyId: "r1",
  message: "Make the Hero's title shorter",
  reply: "Done: it now reads **Fresh bread**.",
  state: "done",
  stop: "end",
  costUsd: 0.0042,
  tools: [],
  ...over,
});

const shown = (turns: TurnView[]) =>
  render(<ConversationView turns={turns} onOpenLink={vi.fn()} afterReply={() => <p>card</p>} />);

describe("ConversationView (6.9c)", () => {
  it("asks for a first message while there are none", () => {
    shown([]);
    expect(screen.getByText(/Ask the assistant to change your site/)).toBeDefined();
  });

  it("shows the message, the reply, its cost and what follows it, once it has ended", () => {
    shown([turn()]);
    const log = within(screen.getByRole("log", { name: "Conversation with the assistant" }));

    expect(log.getByText("Make the Hero's title shorter")).toBeDefined();
    expect(log.getByText("Fresh bread").tagName).toBe("STRONG");
    expect(log.getByText("This reply cost $0.0042")).toBeDefined();
    expect(log.getByText("card")).toBeDefined();
    expect(screen.getByRole("log").getAttribute("aria-busy")).toBe("false");
  });

  it("says when part of a reply may be missing, and only then (#3138)", () => {
    shown([turn(), turn({ replyId: "r2", partMissing: true })]);
    expect(screen.getAllByText(t("assistant.reply.partMissing"))).toHaveLength(1);
  });

  it("says it is replying before any text, with nothing after it until it ends", () => {
    shown([
      turn({
        state: "replying",
        reply: "",
        costUsd: null,
        tools: [{ callId: "c", state: "running" }],
      }),
    ]);

    expect(screen.getByText("Replying…")).toBeDefined();
    // Announced once it has ended, not as it streams.
    expect(screen.getByRole("log").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Working on your site…");
    expect(screen.queryByText("card")).toBeNull();
  });

  it("names its changes without the label's prefix, counts lookups, and says what was refused", () => {
    shown([
      turn({
        tools: [
          { callId: "a", state: "done" },
          { callId: "b", state: "done" },
          {
            callId: "c",
            state: "done",
            step: { entryId: "e1", label: "AI (Assistant): Edited Hero text" },
          },
          { callId: "d", state: "declined" },
        ],
      }),
    ]);

    expect(screen.getByText("Looked at 2 parts of your site")).toBeDefined();
    expect(
      within(screen.getByRole("list", { name: "Changes in this reply" })).getByText(
        "Edited Hero text",
      ),
    ).toBeDefined();
    expect(screen.getByText("You said no to a change.")).toBeDefined();
  });

  it("says why a reply stopped early, and words an error by its code alone", () => {
    shown([
      turn({ replyId: "a", stop: "tool-cap" }),
      turn({ replyId: "code", stop: "code-too-long" }),
      turn({ replyId: "b", state: "failed", error: "no-credit", costUsd: null }),
      turn({
        replyId: "c",
        state: "failed",
        error: "Upstream said: <secret prompt>",
        costUsd: null,
      }),
    ]);

    expect(screen.getByText(/at most 25 changes or lookups/)).toBeDefined();
    expect(
      screen.getByText(
        "Stopped: the code was too long to finish, so that section or element wasn't added or changed. Ask for something simpler.",
      ),
    ).toBeDefined();
    const alerts = screen.getAllByRole("alert").map((each) => each.textContent);
    expect(alerts).toEqual([
      "Your OpenRouter account has run out of credit. Add credit on OpenRouter, then try again.",
      "Something went wrong. Try again.",
    ]);
  });

  it("says a stopped or failed reply cost at least what's shown, as its cut call isn't in it (#2670)", () => {
    shown([
      turn({ replyId: "a", stop: "end", costUsd: 0.01 }),
      turn({ replyId: "b", stop: "stopped", costUsd: 0.02 }),
      turn({ replyId: "c", stop: "limit-reached", costUsd: 0.03 }),
      turn({ replyId: "d", state: "failed", error: "offline", costUsd: 0.04 }),
    ]);
    expect(screen.getByText("This reply cost $0.01")).toBeDefined();
    expect(screen.getByText("This reply cost at least $0.02")).toBeDefined();
    expect(screen.getByText("This reply cost $0.03")).toBeDefined();
    expect(screen.getByText("This reply cost at least $0.04")).toBeDefined();
  });

  it("words a server's refusal as the server's, not OpenRouter's (5.20)", () => {
    render(
      <ConversationView
        turns={[turn({ state: "failed", error: "unauthorized" })]}
        onOpenLink={() => undefined}
        provider={{
          kind: "server",
          baseUrl: "https://ai.example.org/v1",
          hasKey: true,
          onLocalNetwork: false,
        }}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe(
      "The server didn't accept your key. Check it in Settings › Assistant.",
    );
  });

  it("names a server on the local network that didn't answer, and blames no internet (#2652)", () => {
    render(
      <ConversationView
        turns={[turn({ state: "failed", error: "offline" })]}
        onOpenLink={() => undefined}
        provider={{
          kind: "lmstudio",
          baseUrl: "http://192.168.1.101:1234/v1",
          onLocalNetwork: true,
        }}
      />,
    );
    const alert = screen.getByRole("alert").textContent ?? "";
    expect(alert).toContain("LM Studio at 192.168.1.101:1234 didn't answer.");
    expect(alert).toContain("Serve on Local Network");
    expect(alert).not.toMatch(/internet|couldn't be reached/i);
  });
});
