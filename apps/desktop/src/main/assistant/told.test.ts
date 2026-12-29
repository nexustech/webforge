import { givenKeysIn } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { aiRequestSchema, TOLD_MAX } from "../../shared/ipc/ai.js";
import type { ConversationTurn } from "../../shared/ipc/assistant.js";
import { createTold } from "./told.js";

let nth = 0;
/** A turn in which the person said `message`. */
const turn = (message: string, more: Partial<ConversationTurn> = {}): ConversationTurn => {
  nth += 1;
  return {
    replyId: `reply-${nth}`,
    message,
    reply: "",
    state: "done",
    costUsd: null,
    steps: [],
    links: [],
    ...more,
  };
};
/** The details told in `turns`, as a new conversation's. */
const told = (...turns: ConversationTurn[]) => createTold().in("site", turns);

describe("the details the person told the assistant (#3075)", () => {
  it("are every kind in a message they typed, however long ago", () => {
    const first = turn("Ring 0113 496 0001, open from 9am on Mondays. The full service is 850");
    const later = Array.from({ length: 12 }, () => turn("Make it shorter"));
    expect([...told(first, ...later)].toSorted()).toEqual([
      "amount:850.00",
      "day:mon",
      "phone:01134960001",
      "time:09:00",
    ]);
  });

  it("are in an answer they typed or clicked, and its note, but not in what else was offered", () => {
    const asked = (answer?: string, note?: string) =>
      turn("Write a price", {
        questions: [
          {
            callId: "call-1",
            question: "Is £700 right, or another?",
            answers: ["£850", "£900"],
            ...(answer === undefined
              ? {}
              : { answer: { answer, ...(note === undefined ? {} : { note }) } }),
          },
        ],
      });
    expect(told(asked("£850"))).toEqual(["amount:850.00", "price:850.00"]);
    expect(told(asked("About 820", "£20 off on Tuesdays"))).toEqual(
      expect.arrayContaining(["amount:820.00", "amount:20.00", "day:tue"]),
    );
    expect(told(asked("Yes"))).toEqual([]);
    expect(told(asked())).toEqual([]);
  });

  it("are never in the assistant's own words, a suggestion of its clicked included", () => {
    const suggested = turn("Hello", {
      reply: "Your full service is £850",
      suggestions: ["Add a full service at £850"],
      steps: [{ entryId: "h1", label: "AI (Assistant): Edited £850" }],
    });
    expect(told(suggested, turn("Add a full service at £850"))).toEqual([]);
    // Typed in words of their own, it's theirs.
    expect(told(suggested, turn("Yes, add a full service at £850"))).toContain("amount:850.00");
  });

  it("are in a message whose reply was stopped or failed", () => {
    for (const more of [{ state: "failed" }, { stop: "stopped" }, { state: "replying" }] as const) {
      expect(told(turn("It's £850", more))).toContain("amount:850.00");
    }
  });

  it("keep the newest, as many as a request takes, none too long for one", () => {
    const many = Array.from({ length: TOLD_MAX + 1 }, (_, index) => turn(`n${index}`));
    const store = createTold((texts) => new Set([...texts].map((text) => `amount:${text}`)));
    const keys = store.in("site", many);
    expect(keys).toHaveLength(TOLD_MAX);
    expect(keys[0]).toBe(`amount:n${TOLD_MAX}`);
    expect(keys).not.toContain("amount:n0");
    const long = `${"a".repeat(400)}@example.com`;
    const request = {
      kind: "command",
      name: "addPage",
      input: {},
      app: "Assistant",
      told: [...told(turn(`Write to ${long} or 0113 496 0001`))],
    };
    expect(request.told).toEqual(["phone:01134960001"]);
    expect(aiRequestSchema.safeParse(request).success).toBe(true);
    expect(aiRequestSchema.safeParse({ ...request, told: keys }).success).toBe(true);
    expect(aiRequestSchema.safeParse({ ...request, told: [...keys, "x"] }).success).toBe(false);
  });

  it("are searched for once a message, an answer given meanwhile as well, until it's forgotten", () => {
    const find = vi.fn(givenKeysIn);
    const store = createTold(find);
    const question = { callId: "call-1", question: "How much?", answers: ["£850"] };
    const waiting = turn("Open from 9am", { questions: [question] });
    expect(store.in("site", [waiting])).toEqual(["time:09:00"]);
    expect(store.in("site", [waiting])).toEqual(["time:09:00"]);
    expect(find).toHaveBeenCalledTimes(1);
    const answered = { ...waiting, questions: [{ ...question, answer: { answer: "£850" } }] };
    expect(store.in("site", [answered])).toContain("amount:850.00");
    expect(find).toHaveBeenCalledTimes(2);
    expect(store.in("another", [])).toEqual([]);
    store.forget("site");
    expect(store.in("site", [])).toEqual([]);
    store.in("site", [answered]);
    expect(find).toHaveBeenCalledTimes(4);
  });
});
