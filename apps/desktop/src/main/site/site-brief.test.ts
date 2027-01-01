import { STYLE_BRIEF_MAX } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANSWER_WITHIN_MS, aiInternalChannels, type BriefOutcome } from "../../shared/ipc/ai.js";
import type { AiWindow } from "../ai-apps/ai-ipc.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { type BriefTemplate, briefProblem, createSiteBriefs, siteChoices } from "./site-brief.js";

const TRADES: BriefTemplate = {
  id: "trades",
  category: "trades",
  theme: "workshop",
  pages: [
    { id: "home", title: "Home", home: true },
    { id: "services", title: "Services", home: false },
    { id: "contact", title: "Contact", home: false },
  ],
};

const brief = {
  businessType: "trades",
  businessKind: "AutoRepair",
  name: "Rapidfix Vehicle Repair",
  colours: { colour: "#c62828" },
} as const;

/** Briefs over a fake window, which records what it's sent, and its page starting over. */
function setUp(options: { window?: boolean; timeoutMs?: number; answerWithinMs?: number } = {}) {
  const sent: unknown[][] = [];
  const window: AiWindow = {
    webContents: {
      send: (...args: unknown[]) => {
        sent.push(args);
      },
      isCrashed: () => false,
    },
  };
  const briefs = createSiteBriefs({
    window: () => (options.window === false ? undefined : window),
    templates: () => [TRADES],
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.answerWithinMs === undefined ? {} : { answerWithinMs: options.answerWithinMs }),
  });
  const fake = fakeIpc();
  briefs.register(fake.ipc, trustedSender);
  /** The window says what became of brief `id`, an id main sent it (#1981). */
  const answer = (id: unknown, outcome: BriefOutcome) => {
    if (typeof id !== "number") throw new Error(`Not a brief's id: ${String(id)}`);
    return fake.invoke(aiInternalChannels.briefAnswer, id, outcome);
  };
  return {
    briefs,
    sent,
    answer,
    // The window's page loading again, as the briefs' group passes it on (#2682).
    startOver: () => briefs.pageLoading(),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("what a brief chooses from (4.12a, AIB-5)", () => {
  it("lists each business type's kinds, templates with their pages, and recipes; the themes and palettes", () => {
    const choices = siteChoices([TRADES]);
    const trades = choices.businessTypes.find(({ type }) => type === "trades");

    expect(trades?.kinds).toContainEqual({ kind: "AutoRepair", label: "Vehicle repair" });
    expect(trades?.templates).toEqual([
      { id: "trades", name: expect.any(String), theme: "workshop", pages: TRADES.pages },
    ]);
    expect(trades?.recipes.length).toBeGreaterThan(0);
    expect(choices.themes).toContainEqual({
      id: "bistro",
      name: "Bistro",
      about: "Warm and earthy, for cafés, restaurants, pubs and bakeries",
    });
    // Main's own catalogue holds every one's words (#2109), so none falls back to its id.
    for (const { id, name, about } of choices.themes) {
      expect(name, id).not.toBe(id);
      expect(about, id).not.toBe("");
    }
    expect(choices.palettes.length).toBeGreaterThan(0);
  });

  it("refuses a brief that doesn't fit what ships, saying what would", () => {
    expect(briefProblem({ ...brief }, [TRADES])).toBeUndefined();
    expect(briefProblem({ ...brief, businessKind: "Bakery" }, [TRADES])).toMatch(
      /isn't a kind of trades business: .*AutoRepair/,
    );
    // A new app or product is a kind of services, and of nothing else (#1634).
    const launching = { businessKind: "Organization", name: "Rosa's" } as const;
    expect(briefProblem({ ...launching, businessType: "services" }, [TRADES])).toBeUndefined();
    expect(briefProblem({ ...launching, businessType: "trades" }, [TRADES])).toMatch(
      /isn't a kind of trades business/,
    );
    expect(briefProblem({ ...brief, template: "cafe" }, [TRADES])).toMatch(
      /"cafe" isn't a trades template: trades/,
    );
    expect(briefProblem({ ...brief, leaveOut: ["home"] }, [TRADES])).toBe(
      "The home page can't be left out.",
    );
    expect(briefProblem({ ...brief, leaveOut: ["about"] }, [TRADES])).toMatch(/no page "about"/);
    expect(briefProblem({ ...brief, recipes: ["menu"] }, [TRADES])).toMatch(
      /"menu" isn't a trades page recipe/,
    );
    expect(briefProblem({ ...brief, theme: "tartan" }, [TRADES])).toMatch(/no theme "tartan"/);
    expect(briefProblem({ ...brief, colours: { palette: "tartan" } }, [TRADES])).toMatch(
      /no palette "tartan"/,
    );
  });
});

describe("a brief, shown to the person (4.12a, AIB-5)", () => {
  it("opens in the window, and answers done with the site once the person creates it", async () => {
    const { briefs, sent, answer } = setUp();

    const asked = briefs.ask(brief, "Claude");
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const [channel, id, shown] = sent[0] ?? [];
    expect(channel).toBe("ai:brief");
    expect(shown).toMatchObject({ name: "Rapidfix Vehicle Repair", businessKind: "AutoRepair" });
    await answer(id, "created");

    expect(await asked).toEqual({
      status: "done",
      data: { created: true, name: "Rapidfix Vehicle Repair" },
    });
  });

  it.each([
    ["declined", "declined"],
    ["refused", "refused"],
    ["busy", "busy"],
  ] as const)("answers %s when the window says so", async (outcome, status) => {
    const { briefs, sent, answer } = setUp();
    const asked = briefs.ask(brief, "Claude");
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    await answer(sent[0]?.[1], outcome);

    expect(await asked).toMatchObject({ status });
  });

  it("says a site saved but not opened was made, and not to make it again (#2751)", async () => {
    const { briefs, sent, answer } = setUp();
    const asked = briefs.ask(brief, "Claude");
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    await answer(sent[0]?.[1], "saved");

    expect(await asked).toEqual({
      status: "done",
      data: {
        created: true,
        open: false,
        message: expect.stringMatching(/made and saved, but it isn't open.*Don't make it again/),
      },
    });
  });

  it("shows one brief at a time, and takes no answer for another", async () => {
    const { briefs, sent, answer } = setUp();
    const first = briefs.ask(brief, "Claude");
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(await briefs.ask(brief, "Claude")).toMatchObject({ status: "busy" });
    await answer(99, "created");
    await answer(sent[0]?.[1], "declined");
    expect(await first).toMatchObject({ status: "declined" });
  });

  it("declines one the window started over without answering, or that waited too long", async () => {
    const reloaded = setUp();
    const asked = reloaded.briefs.ask(brief, "Claude");
    await vi.waitFor(() => expect(reloaded.sent).toHaveLength(1));
    reloaded.startOver();
    expect(await asked).toMatchObject({ status: "declined" });

    vi.useFakeTimers();
    const slow = setUp({ timeoutMs: 1_000 });
    const waiting = slow.briefs.ask(brief, "Claude");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await waiting).toMatchObject({ status: "declined" });
  });

  it("refuses a brief that isn't one, or that doesn't fit, before showing anything", async () => {
    const { briefs, sent } = setUp();

    expect(await briefs.ask({ name: "No type" }, "Claude")).toMatchObject({ status: "invalid" });
    expect(await briefs.ask({ ...brief, colours: { colour: "red" } }, "Claude")).toMatchObject({
      status: "invalid",
    });
    expect(await briefs.ask({ ...brief, template: "cafe" }, "Claude")).toMatchObject({
      status: "invalid",
    });
    expect(sent).toEqual([]);
    expect(await setUp({ window: false }).briefs.ask(brief, "Claude")).toMatchObject({
      status: "not-found",
    });
  });
});

describe("a brief's style brief (AS-1, #2773)", () => {
  it("goes to the window as the app wrote it", async () => {
    const { briefs, sent, answer } = setUp();
    const styleBrief = "a".repeat(STYLE_BRIEF_MAX);
    const asked = briefs.ask({ ...brief, styleBrief }, "Claude");
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.[2]).toMatchObject({ styleBrief });
    await answer(sent[0]?.[1], "declined");
    await asked;
  });

  it.each([
    ["one character too long", `Calm.${"a".repeat(STYLE_BRIEF_MAX - 4)}`],
    ["blank", "  "],
  ])(
    "is refused when it's %s, naming it and never repeating it, with nothing shown",
    async (_, styleBrief) => {
      const { briefs, sent } = setUp();
      const answered = await briefs.ask({ ...brief, styleBrief }, "Claude");
      expect(answered).toMatchObject({
        status: "invalid",
        message: expect.stringContaining("styleBrief"),
      });
      expect(JSON.stringify(answered)).not.toContain("Calm.");
      expect(sent).toEqual([]);
    },
  );
});

describe("a brief the person takes a while over (4.12a, #778 review)", () => {
  it("answers waiting with its id after the wait, and briefStatus gives the outcome, once", async () => {
    vi.useFakeTimers();
    const { briefs, sent, answer } = setUp();

    const asked = briefs.ask(brief, "Claude");
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    const first = await asked;
    expect(first).toEqual({
      status: "waiting",
      data: { briefId: sent[0]?.[1] },
      message:
        "The person is checking the quick start: ask briefStatus with this briefId in a while.",
    });
    const briefId = (first as { data: { briefId: number } }).data.briefId;
    expect(briefs.status({ briefId }, "Claude")).toMatchObject({ status: "waiting" });
    // Still shown: another brief waits its turn.
    expect(await briefs.ask(brief, "Claude")).toMatchObject({ status: "busy" });

    await answer(briefId, "created");
    expect(briefs.status({ briefId }, "Claude")).toEqual({
      status: "done",
      data: { created: true, name: "Rapidfix Vehicle Repair" },
    });
    // Read once.
    expect(briefs.status({ briefId }, "Claude")).toMatchObject({ status: "not-found" });
  });

  it("stops waiting when the app gives up on the request, without declining the brief", async () => {
    const { briefs, sent, answer } = setUp();
    const cancel = new AbortController();

    const asked = briefs.ask(brief, "Claude", cancel.signal);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    cancel.abort();
    const briefId = sent[0]?.[1] as number;
    expect(await asked).toMatchObject({ status: "waiting", data: { briefId } });

    // The quick start stays open, and the person still decides.
    await answer(briefId, "declined");
    expect(briefs.status({ briefId }, "Claude")).toMatchObject({ status: "declined" });
  });

  it("shows an app its own briefs only, and forgets an unread outcome after a while", async () => {
    vi.useFakeTimers();
    const { briefs, sent, answer } = setUp({ answerWithinMs: 1_000 });
    const asked = briefs.ask(brief, "Claude");
    await vi.advanceTimersByTimeAsync(1_000);
    await asked;
    const briefId = sent[0]?.[1] as number;

    expect(briefs.status({ briefId }, "Cursor")).toMatchObject({ status: "not-found" });
    expect(briefs.status({ briefId: 999 }, "Claude")).toMatchObject({ status: "not-found" });
    expect(briefs.status({ briefId: "one" }, "Claude")).toMatchObject({ status: "invalid" });

    await answer(briefId, "created");
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(briefs.status({ briefId }, "Claude")).toMatchObject({ status: "not-found" });
  });
});
