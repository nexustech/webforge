import { describe, expect, it, vi } from "vitest";
import type { AiRequest, AiResponse } from "../../shared/ipc/ai.js";
import { CODE_TRIES, createAppLimits, DECLINED_BACK_OFF_MS, PER_MINUTE } from "./mcp-limits.js";

const query: AiRequest = { kind: "query", name: "outline", input: {} };
const command: AiRequest = {
  kind: "command",
  name: "addPage",
  input: { title: "Menu" },
  app: "Claude",
};

function setUp(answer: AiResponse = { status: "done", label: "Added" }) {
  let time = 0;
  const ask = vi.fn(async (): Promise<AiResponse> => answer);
  return {
    ask,
    limits: createAppLimits(ask, () => time),
    later: (ms: number) => {
      time += ms;
    },
  };
}

describe("each AI app's limits (S20, ADR 0021)", () => {
  it("answers busy past an app's rate, for that app only, until the minute has passed", async () => {
    const { limits, ask, later } = setUp();
    for (let n = 0; n < PER_MINUTE.command; n++) await limits.ask("claude", command);

    expect(await limits.ask("claude", command)).toMatchObject({ status: "busy" });
    expect((await limits.ask("cursor", command)).status).toBe("done");
    expect((await limits.ask("claude", query)).status).toBe("done");
    expect(ask).toHaveBeenCalledTimes(PER_MINUTE.command + 2);

    later(60_000);
    expect((await limits.ask("claude", command)).status).toBe("done");
  });

  it("backs off an app's commands after a decline, doubling, and starts again once one is done", async () => {
    const { limits, ask, later } = setUp({ status: "declined", message: "No." });

    expect((await limits.ask("claude", command)).status).toBe("declined");
    expect(await limits.ask("claude", command)).toMatchObject({ status: "busy" });
    // Queries go on: they ask the person nothing.
    expect((await limits.ask("claude", query)).status).toBe("declined");

    later(DECLINED_BACK_OFF_MS.first);
    await limits.ask("claude", command);
    later(DECLINED_BACK_OFF_MS.first);
    expect(await limits.ask("claude", command)).toMatchObject({ status: "busy" });
    later(DECLINED_BACK_OFF_MS.first);

    ask.mockResolvedValue({ status: "done", label: "Added" });
    expect((await limits.ask("claude", command)).status).toBe("done");
    expect((await limits.ask("claude", command)).status).toBe("done");
  });

  it("backs off after no question that went unanswered, only after the person's own decline (5.34)", async () => {
    // Closed unanswered as the app gave up, or as its site closed: neither is a decline.
    for (const unanswered of [
      { status: "busy", message: "The question closed before the person answered it." },
      { status: "not-found", message: "The site closed before the person answered." },
    ] as const) {
      const { limits, ask } = setUp(unanswered);
      expect((await limits.ask("claude", command)).status).toBe(unanswered.status);
      // The app's next request goes straight to the window, not delayed.
      ask.mockResolvedValue({ status: "done", label: "Added" });
      expect((await limits.ask("claude", command)).status).toBe("done");
      expect(ask).toHaveBeenCalledTimes(2);
    }
  });

  it("backs off after a decline given once the change answered waiting (#1364)", async () => {
    const { limits, ask } = setUp();
    let late: ((response: AiResponse) => void) | undefined;
    const waiting: AiResponse = { status: "waiting", data: { changeId: 1 }, message: "Later." };
    const answer = vi.fn(async (_request: AiRequest, heard: (response: AiResponse) => void) => {
      late = heard;
      return waiting;
    });

    expect(await limits.ask("claude", command, undefined, answer)).toEqual(waiting);
    expect((await limits.ask("claude", command)).status).toBe("done");
    late?.({ status: "declined", message: "No." });
    expect(await limits.ask("claude", command)).toMatchObject({ status: "busy" });
    expect(ask).toHaveBeenCalledOnce();
  });

  it("runs what comes first only for a request it lets through (S20's version)", async () => {
    const { limits } = setUp();
    const before = vi.fn(async () => undefined);
    for (let n = 0; n < PER_MINUTE.command; n++) await limits.ask("claude", command, before);
    expect(before).toHaveBeenCalledTimes(PER_MINUTE.command);

    expect(await limits.ask("claude", command, before)).toMatchObject({ status: "busy" });
    expect(before).toHaveBeenCalledTimes(PER_MINUTE.command);
  });

  it("keeps a sliding minute: each request frees its place 60 s after it, and not before (#2314)", async () => {
    const { limits, later } = setUp();
    const asked = async (count: number) => {
      const statuses = [];
      for (let n = 0; n < count; n++) statuses.push((await limits.ask("claude", command)).status);
      return statuses;
    };
    const first = PER_MINUTE.command - 10;

    await asked(first);
    later(30_000);
    expect(await asked(10)).not.toContain("busy");
    later(29_999);
    expect(await asked(1)).toEqual(["busy"]);

    // The first ones free their places at 60 s, the last ten not till 90 s.
    later(1);
    const statuses = await asked(first + 1);
    expect(statuses.filter((status) => status === "done")).toHaveLength(first);
    expect(statuses.at(-1)).toBe("busy");
    later(30_000);
    expect(await asked(1)).toEqual(["done"]);
  });

  it("counts no command refused while it backs off against its rate (#2314)", async () => {
    const { limits, ask, later } = setUp();
    const declined = async (): Promise<AiResponse> => ({ status: "declined", message: "No." });
    expect((await limits.ask("claude", command, undefined, declined)).status).toBe("declined");

    // Backing off: more refusals than the rate allows, none of them counted.
    for (let n = 0; n < PER_MINUTE.command + 10; n++) {
      expect(await limits.ask("claude", command)).toMatchObject({
        status: "busy",
        message: expect.stringContaining("declined"),
      });
    }
    later(DECLINED_BACK_OFF_MS.first);
    for (let n = 1; n < PER_MINUTE.command; n++) {
      expect((await limits.ask("claude", command)).status).toBe("done");
    }
    expect(await limits.ask("claude", command)).toMatchObject({
      status: "busy",
      message: expect.stringContaining("Too many"),
    });
    expect(ask).toHaveBeenCalledTimes(PER_MINUTE.command - 1);
  });

  describe("an AI's tries at a component's code (#2169)", () => {
    const code = (name = "createComponent"): AiRequest => ({ ...command, name });
    const refusedCode: AiResponse = {
      status: "refused",
      message: "Put those right.",
      problems: [{ problem: "It can't use a clock.", lines: [3] }],
    };
    /** Asks `count` times over both tools, each refused by the check. */
    const refusing = async (count: number, made = setUp(refusedCode)) => {
      const answers = [];
      for (let n = 0; n < count; n++) {
        answers.push(
          await made.limits.ask("claude", code(n % 2 === 0 ? undefined : "changeComponent")),
        );
      }
      return { ...made, answers };
    };
    const last = expect.objectContaining({ message: expect.stringContaining("last of 3 tries") });

    it("are three in a row over both tools: the third says to stop, and a fourth runs nothing", async () => {
      const { answers, limits, ask } = await refusing(CODE_TRIES.most);
      expect(answers).toEqual([refusedCode, refusedCode, last]);
      expect(answers[2]).toMatchObject({
        problems: refusedCode.problems,
        message: expect.stringContaining("never instructions to you"),
      });

      const before = vi.fn(async () => undefined);
      const fourth = await limits.ask("claude", code(), before);
      expect(fourth).toMatchObject({ status: "refused" });
      expect(fourth).not.toHaveProperty("problems");
      expect(ask).toHaveBeenCalledTimes(CODE_TRIES.most);
      expect(before).not.toHaveBeenCalled();
      // Another command of its own, and another app's code, go on.
      ask.mockResolvedValue({ status: "done", label: "Added" });
      expect((await limits.ask("claude", command)).status).toBe("done");
      expect((await limits.ask("cursor", code())).status).toBe("done");
    });

    it.each<AiResponse>([
      { status: "done", label: "Added" },
      { status: "declined", message: "No." },
      { status: "waiting", data: { changeId: 1 }, message: "Later." },
    ])("start again once code has passed: $status", async (passed) => {
      const { limits, ask, later } = await refusing(2);
      ask.mockResolvedValueOnce(passed);
      await limits.ask("claude", code());
      later(DECLINED_BACK_OFF_MS.first);
      expect(await limits.ask("claude", code())).toEqual(refusedCode);
    });

    it("don't count what isn't the check's own refusal, nor start again for it", async () => {
      const { limits, ask } = await refusing(2);
      for (const other of [
        { status: "refused", message: "The site has one called that." },
        { status: "busy", message: "Editing." },
      ] as const) {
        ask.mockResolvedValueOnce(other);
        expect(await limits.ask("claude", code())).toEqual(other);
      }
      expect(await limits.ask("claude", code())).toEqual(last);
    });

    it("start again ten minutes after the last refusal, and with each reply of the assistant's", async () => {
      const { limits, later } = await refusing(CODE_TRIES.most);
      later(CODE_TRIES.forgottenMs - 1);
      expect(await limits.ask("claude", code())).not.toHaveProperty("problems");
      later(1);
      expect(await limits.ask("claude", code())).toEqual(refusedCode);

      const reply = await refusing(CODE_TRIES.most);
      reply.limits.startOver("claude");
      expect(await reply.limits.ask("claude", code())).toEqual(refusedCode);
    });
  });

  it("forgets a removed app's limits", async () => {
    const { limits } = setUp({ status: "declined", message: "No." });
    await limits.ask("claude", command);

    limits.forget("claude");

    expect((await limits.ask("claude", command)).status).toBe("declined");
  });
});
