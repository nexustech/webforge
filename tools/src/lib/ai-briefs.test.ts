import { describe, expect, it } from "vitest";
import {
  autoScore,
  BRIEFS,
  briefOf,
  readScores,
  scoreRowSchema,
  siteCheckLevels,
  summarise,
} from "./ai-briefs.js";

describe("BRIEFS", () => {
  it("are five or six, each with its own id, and its details in its description", () => {
    expect(BRIEFS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(BRIEFS.map((brief) => brief.id)).size).toBe(BRIEFS.length);
    for (const brief of BRIEFS) {
      expect(brief.description).toContain(brief.name);
      expect(brief.description).toContain(brief.phone);
      expect(brief.description).toContain(brief.email);
      // Made up: UK numbers kept for drama, and addresses at .example.
      expect(brief.phone).toMatch(/^(01632 960|07700 900|020 7946 0)/);
      expect(brief.email).toMatch(/\.example$/);
    }
  });
});

describe("briefOf", () => {
  it("finds a brief by id, and names the ones there are when it can't", () => {
    expect(briefOf("cafe").name).toBe("The Little Kettle");
    expect(() => briefOf("bakery")).toThrow("The briefs: cafe, plumber");
  });
});

describe("autoScore", () => {
  const cafe = briefOf("cafe");

  it("finds the pages asked for, the name on the home page and the contact details", () => {
    const score = autoScore(cafe, [
      {
        file: "index.html",
        html:
          "<html><head><title>Home</title><style>p{}</style></head><body>" +
          "<h1>The Little Kettle</h1><script>var x = 1;</script>" +
          "<a href='tel:01632960418'>(01632) 960-418</a></body></html>",
      },
      { file: "menu.html", html: "<title>Our food</title>" },
      { file: "page-2.html", html: "<title>About us</title>" },
      { file: "find-us.html", html: "<p>hello@LittleKettle.example &amp; more</p>" },
    ]);
    expect(score).toEqual({
      pages: 4,
      pagesAskedFound: 2,
      pagesAsked: 3,
      nameOnHome: true,
      phoneFound: true,
      emailFound: true,
    });
  });

  it("says when the home page is missing or holds no name", () => {
    expect(autoScore(cafe, [{ file: "about.html", html: "The Little Kettle" }])).toMatchObject({
      nameOnHome: false,
      pagesAskedFound: 1,
      phoneFound: false,
      emailFound: false,
    });
  });
});

describe("scoreRowSchema", () => {
  it("takes a row of numbers and marks, and refuses one with text in it", () => {
    const row = {
      kind: "score",
      brief: "cafe",
      path: "assistant",
      maxTokens: 4096,
      commit: "1a2cf0803",
      at: "2026-12-08T02:00:00.000Z",
      pages: 4,
      pagesAskedFound: 3,
      pagesAsked: 3,
      nameOnHome: true,
      phoneFound: true,
      emailFound: false,
      siteCheck: { mustFix: 0, shouldFix: 2 },
      offComputerRequests: 0,
      sidewaysAtPhone: 1,
      marks: { fits: true, suits: false, publish: false },
    };
    expect(scoreRowSchema.parse(row)).toEqual(row);
    expect(scoreRowSchema.safeParse({ ...row, notes: "a reply about cakes" }).success).toBe(false);
  });
});

describe("siteCheckLevels", () => {
  const found = {
    mode: "export",
    found: [
      { rule: "contrast", level: "should", places: [{ page: "p1" }, { page: "p2" }] },
      { rule: "alt-text", level: "must", places: [{ media: "m1" }] },
      { rule: "meta", level: "should", places: [{ page: "p1" }] },
    ],
  };

  it("counts the places each level found, from the data alone or beside a status", () => {
    expect(siteCheckLevels(JSON.stringify(found))).toEqual({ should: 3, must: 1 });
    expect(siteCheckLevels(JSON.stringify({ status: "done", data: found }))).toEqual({
      should: 3,
      must: 1,
    });
  });

  it("gives null for an answer that isn't JSON or isn't Site Check's", () => {
    expect(siteCheckLevels("No site is open.")).toBeNull();
    expect(siteCheckLevels('{"found":"none"}')).toBeNull();
  });
});

describe("summarise", () => {
  const header = {
    kind: "run",
    brief: "cafe",
    path: "app",
    maxTokens: 32768,
    commit: "1a2cf0803",
    at: "2026-12-08T02:00:00.000Z",
    model: "qwen/qwen3-8b",
    upstream: "local",
  };
  const call = (completion: number, finish: string, args: number, refused: string | null = null) =>
    JSON.stringify({
      kind: "call",
      at: "2026-12-08T02:00:00.000Z",
      ms: 2000,
      promptTokens: 1000,
      completionTokens: completion,
      reasoningTokens: 100,
      finishReason: finish,
      toolCalls: 1,
      largestToolArgsChars: args,
      costUsd: null,
      refused,
    });

  it("sums a run's calls, its largest output and the calls cut at their cap", () => {
    const lines = [
      JSON.stringify(header),
      call(4096, "length", 12000),
      call(500, "tool_calls", 300),
      call(0, "", 0, "cost-cap"),
      JSON.stringify({
        kind: "loop",
        stop: "done",
        modelCalls: 2,
        toolCalls: 2,
        toolErrors: 0,
        ms: 61000,
      }),
      "",
    ];
    expect(summarise(lines)).toEqual({
      brief: "cafe",
      path: "app",
      maxTokens: 32768,
      model: "qwen/qwen3-8b",
      upstream: "local",
      commit: "1a2cf0803",
      calls: 2,
      promptTokens: 2000,
      completionTokens: 4596,
      largestCompletion: 4096,
      reasoningTokens: 200,
      cutAtCap: 1,
      toolCalls: 2,
      largestToolArgsChars: 12000,
      costUsd: 0,
      seconds: 61,
      stop: "done",
    });
  });

  it("times a run with no loop line by its calls, and gives no stop", () => {
    const summary = summarise([JSON.stringify(header), call(10, "stop", 0)]);
    expect(summary).toMatchObject({ calls: 1, seconds: 2, stop: null });
  });
});

describe("autoScore: the name, the phone and the head", () => {
  const cafe = briefOf("cafe");

  it("doesn't take the name from the home page's head, only its body", () => {
    const html =
      "<html><head><title>The Little Kettle</title><meta name='x' content='The Little Kettle'></head><body>Welcome</body></html>";
    expect(autoScore(cafe, [{ file: "index.html", html }]).nameOnHome).toBe(false);
  });

  it("finds the phone on one page as written, or with +44 for its leading 0, not across two", () => {
    const page = (html: string) => [{ file: "index.html", html }];
    expect(autoScore(cafe, page("Call +44 1632 960 418")).phoneFound).toBe(true);
    expect(
      autoScore(cafe, [
        { file: "index.html", html: "01632" },
        { file: "contact.html", html: "960 418" },
      ]).phoneFound,
    ).toBe(false);
  });
});

describe("summarise: the assistant's time", () => {
  it("times the assistant from its first call's start to its last call's end, not the person's", () => {
    const header = {
      kind: "run",
      brief: "cafe",
      path: "assistant",
      maxTokens: 4096,
      commit: "1a2cf0803",
      at: "2026-12-08T02:00:00.000Z",
      model: "qwen/qwen3-8b",
      upstream: "local",
    };
    const call = (at: string, ms: number) =>
      JSON.stringify({
        kind: "call",
        at,
        ms,
        promptTokens: 1,
        completionTokens: 1,
        reasoningTokens: null,
        finishReason: "stop",
        toolCalls: 0,
        largestToolArgsChars: 0,
        costUsd: null,
        refused: null,
        failed: false,
      });
    const summary = summarise([
      JSON.stringify(header),
      call("2026-12-08T02:00:10.000Z", 5000),
      call("2026-12-08T02:00:20.000Z", 15000),
      // The person took ten minutes to say how it ended.
      JSON.stringify({
        kind: "loop",
        stop: "done",
        modelCalls: 2,
        toolCalls: 0,
        toolErrors: 0,
        ms: 600000,
      }),
    ]);
    expect(summary).toMatchObject({ seconds: 25, stop: "done" });
  });
});

describe("readScores", () => {
  it("reads each row and refuses one that isn't a score's", () => {
    const row = {
      kind: "score",
      brief: "cafe",
      path: "app",
      maxTokens: 4096,
      commit: "c",
      at: "a",
      pages: 1,
      pagesAskedFound: 1,
      pagesAsked: 3,
      nameOnHome: true,
      phoneFound: true,
      emailFound: true,
      siteCheck: null,
      offComputerRequests: 0,
      sidewaysAtPhone: 0,
      marks: {},
    };
    expect(readScores(`${JSON.stringify(row)}\n\n`)).toEqual([row]);
    expect(() => readScores(JSON.stringify({ ...row, kind: "call" }))).toThrow();
  });
});
