import { describe, expect, it, vi } from "vitest";
import { createAssistantReplies } from "./assistant-replies.js";

const PROJECT = "3f1b7c9e-0000-4000-8000-000000000001";

describe("the assistant's replies (6.9b, #2004)", () => {
  it("starts no reply while the site's held changes are being applied", async () => {
    const endpoint = vi.fn(async () => ({ status: "not-signed-in" }) as const);
    const replies = createAssistantReplies({
      fetchFn: vi.fn<typeof fetch>(),
      projectOf: () => PROJECT,
      emit: vi.fn(),
      openExternal: vi.fn(),
      connectTools: vi.fn(),
      saveVersionBefore: vi.fn(),
      cancelQuestions: vi.fn(),
      preflight: async () => ({ status: "ok", project: PROJECT }),
      endpoint,
      settings: { read: vi.fn(), addCost: vi.fn() },
      held: {
        applying: (project) => project === PROJECT,
        hold: vi.fn(),
        replace: vi.fn(),
        forget: vi.fn(),
        dropStale: vi.fn(),
      },
    });
    expect(await replies.send("session", "Make the header blue", {})).toEqual({ status: "busy" });
    // Refused before anything else: no reply is taken, and no model asked.
    expect(endpoint).not.toHaveBeenCalled();
    expect(replies.replyingIn(PROJECT)).toBe(false);
  });
});
