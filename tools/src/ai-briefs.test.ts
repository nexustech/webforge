import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { summarise } from "@webforge/tools/lib/ai-briefs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Deps,
  main,
  maxTokensOf,
  openRouterPrice,
  report,
  required,
  runApp,
  runAssistant,
  runFile,
  runScore,
  upstreamOf,
} from "./ai-briefs.js";

const tempDir = tempDirFactory("ai-briefs-");

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

/** A model server answering chat calls with each of `answers` in turn, the last one again after. */
async function fakeModel(answers: readonly unknown[]): Promise<string> {
  let next = 0;
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      const answer = answers[Math.min(next++, answers.length - 1)];
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(answer));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

const plain = {
  choices: [{ finish_reason: "stop", message: { content: "Done." } }],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
};
const toolCall = {
  choices: [
    {
      finish_reason: "tool_calls",
      message: {
        tool_calls: [{ id: "c1", type: "function", function: { name: "plan", arguments: "{}" } }],
      },
    },
  ],
  usage: { prompt_tokens: 100, completion_tokens: 50 },
};

/** Deps for a test: nothing reaches a terminal, Git or Webforge. */
function testDeps(
  overrides: Partial<Deps> = {},
): Deps & { said: string[]; counts: { removed: number } } {
  const said: string[] = [];
  const counts = { removed: 0 };
  const deps: Deps = {
    ask: async () => "",
    say: (text) => said.push(text),
    commit: () => "abc1234",
    now: Date.now,
    fetch,
    readFile: async () => new Uint8Array(),
    unpackExtension: async () => ({
      entry: "bridge.mjs",
      env: {},
      remove: async () => {
        counts.removed += 1;
      },
    }),
    connect: () => ({
      initialize: async () => "Use the tools.",
      tools: async () => [{ name: "plan", inputSchema: { type: "object" } }],
      call: async () => ({ text: "ok", isError: false }),
      close: () => undefined,
    }),
    openFromDisk: async () => ({ offComputerRequests: 0, sidewaysAtPhone: 1 }),
    assistantPort: 0,
    ...overrides,
  };
  return { ...deps, said, counts };
}

const linesOf = async (file: string) =>
  (await readFile(file, "utf8"))
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe("upstreamOf", () => {
  it("takes a model server's address as local, and OpenRouter only with a cost cap", () => {
    expect(upstreamOf(["--upstream", "http://192.168.1.20:1234/v1"])).toEqual({
      kind: "local",
      base: "http://192.168.1.20:1234/v1",
    });
    expect(upstreamOf(["--upstream", "openrouter", "--cost-cap", "2.5"])).toEqual({
      kind: "openrouter",
      base: "https://openrouter.ai/api/v1",
      costCapUsd: 2.5,
    });
  });

  it("refuses no address, something that isn't one, and OpenRouter with no cap", () => {
    expect(() => upstreamOf([])).toThrow("--upstream");
    expect(() => upstreamOf(["--upstream", "macbook"])).toThrow("isn't an address");
    expect(() => upstreamOf(["--upstream", "openrouter"])).toThrow("--cost-cap");
    expect(() => upstreamOf(["--upstream", "openrouter", "--cost-cap", "0"])).toThrow("--cost-cap");
  });
});

describe("required and maxTokensOf", () => {
  it("gives a required option or names it, and the cap the assistant has unless 32768 is asked", () => {
    expect(required(["--brief", "cafe"], "--brief")).toBe("cafe");
    expect(() => required([], "--out")).toThrow("Give --out.");
    expect(maxTokensOf([])).toBe(4096);
    expect(maxTokensOf(["--max-tokens", "32768"])).toBe(32768);
    expect(() => maxTokensOf(["--max-tokens", "8000"])).toThrow("4096 or 32768");
  });
});

describe("runFile", () => {
  it("names a run's file by its brief, path, cap, model and start", () => {
    expect(
      runFile("out", {
        brief: "cafe",
        path: "app",
        maxTokens: 32768,
        model: "qwen/qwen3-8b",
        at: "2026-12-08T02:00:00.000Z",
      }),
    ).toBe(join("out", "cafe-app-32768-qwen_qwen3-8b-2026-12-08T02-00-00-000Z.jsonl"));
  });
});

describe("openRouterPrice", () => {
  const list = {
    data: [
      {
        id: "big/model",
        pricing: { prompt: "0.000003", completion: "0.000015", request: "0.001" },
      },
      { id: "plain/model", pricing: { prompt: "0", completion: "0.000002" } },
      { id: "openrouter/auto", pricing: { prompt: "-1", completion: "-1" } },
      { id: "odd/model", pricing: { prompt: "Infinity", completion: "1" } },
    ],
  };
  const answering = (status: number) =>
    (async () => new Response(JSON.stringify(list), { status })) as unknown as typeof fetch;

  it("reads a model's price from OpenRouter's list, its per-call fee too", async () => {
    expect(await openRouterPrice("big/model", answering(200))).toEqual({
      promptUsdPerToken: 0.000003,
      completionUsdPerToken: 0.000015,
      requestUsd: 0.001,
    });
    expect(await openRouterPrice("plain/model", answering(200))).toMatchObject({ requestUsd: 0 });
  });

  it("refuses a router's -1, a price that isn't finite, a model it doesn't list, and no list", async () => {
    await expect(openRouterPrice("openrouter/auto", answering(200))).rejects.toThrow(
      "no fixed price",
    );
    await expect(openRouterPrice("odd/model", answering(200))).rejects.toThrow("no fixed price");
    await expect(openRouterPrice("other", answering(200))).rejects.toThrow("no model other");
    await expect(openRouterPrice("big/model", answering(500))).rejects.toThrow("couldn't be read");
  });
});

describe("runAssistant", () => {
  it("records the assistant's calls in a file of the run's own, timed by its calls", async () => {
    const out = await tempDir();
    const upstream = await fakeModel([plain]);
    const run = async (now: number) => {
      const deps = testDeps({
        now: () => now,
        // The person sends the brief through the proxy, then takes their time to answer.
        ask: async () => {
          const base = /at (http:\/\/127\.0\.0\.1:\d+\/v1)/.exec(deps.said.join(""))?.[1];
          await (
            await fetch(`${base}/chat/completions`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ model: "m", max_tokens: 4096, messages: [] }),
            })
          ).text();
          return "done";
        },
      });
      await runAssistant(
        ["--brief", "cafe", "--upstream", upstream, "--model", "qwen/qwen3-8b", "--out", out],
        deps,
      );
      return deps;
    };
    const first = await run(Date.parse("2026-12-08T02:00:00.000Z"));
    await run(Date.parse("2026-12-08T02:30:00.000Z"));

    const files = (await readdir(out)).sort();
    expect(files).toHaveLength(2);
    const lines = await linesOf(join(out, files[0] ?? ""));
    expect(lines.map((line) => line.kind)).toEqual(["run", "call", "loop"]);
    expect(lines[0]).toMatchObject({
      brief: "cafe",
      path: "assistant",
      maxTokens: 4096,
      commit: "abc1234",
    });
    expect(lines[2]).toMatchObject({ stop: "done", modelCalls: 1 });
    const summary = summarise((await readFile(join(out, files[0] ?? ""), "utf8")).split("\n"));
    expect(summary.calls).toBe(1);
    expect(first.said.join("")).toContain("The Little Kettle");
  });
});

describe("an OpenRouter run", () => {
  it("refuses an empty key, before anything is sent", async () => {
    const out = await tempDir();
    const list = {
      data: [{ id: "big/model", pricing: { prompt: "0.000003", completion: "0.000015" } }],
    };
    const sent: string[] = [];
    const deps = testDeps({
      ask: async () => "",
      fetch: (async (url: string) => {
        sent.push(String(url));
        return new Response(JSON.stringify(list), { status: 200 });
      }) as unknown as typeof fetch,
    });
    await expect(
      runAssistant(
        [
          "--brief",
          "cafe",
          "--upstream",
          "openrouter",
          "--cost-cap",
          "1",
          "--model",
          "big/model",
          "--out",
          out,
        ],
        deps,
      ),
    ).rejects.toThrow("No OpenRouter key was given");
    // Only the public list of prices was read.
    expect(sent).toEqual(["https://openrouter.ai/api/v1/models"]);
  });
});

describe("runApp", () => {
  it("runs the model through the app's tools, records its calls and its end, and cleans up", async () => {
    const out = await tempDir();
    const upstream = await fakeModel([toolCall, plain]);
    const called: string[] = [];
    const asked: string[] = [];
    let closed = 0;
    const deps = testDeps({
      ask: async (question) => {
        asked.push(question);
        return "";
      },
      connect: () => {
        return {
          initialize: async () => "Use the tools.",
          tools: async () => [{ name: "plan", inputSchema: { type: "object" } }],
          call: async (name) => {
            called.push(name);
            return { text: "ok", isError: false };
          },
          close: () => {
            closed += 1;
          },
        };
      },
    });
    await runApp(
      [
        "--brief",
        "plumber",
        "--upstream",
        upstream,
        "--model",
        "qwen/qwen3-8b",
        "--out",
        out,
        "--extension",
        "x.mcpb",
        "--max-tokens",
        "32768",
      ],
      deps,
    );

    const [file] = await readdir(out);
    const lines = await linesOf(join(out, file ?? ""));
    expect(lines.map((line) => line.kind)).toEqual(["run", "call", "call", "loop"]);
    expect(lines[0]).toMatchObject({ path: "app", maxTokens: 32768 });
    expect(lines[1]).toMatchObject({ maxTokens: 32768, toolCalls: 1 });
    expect(lines[3]).toMatchObject({ stop: "done", modelCalls: 2, toolCalls: 1 });
    expect(called).toEqual(["plan"]);
    expect(closed).toBe(1);
    expect(deps.counts.removed).toBe(1);
    // A local model's run asks nothing: no key for the app (AIA-19).
    expect(asked).toEqual([]);
  });

  it("removes the unpacked bridge when the app can't be reached", async () => {
    const out = await tempDir();
    const deps = testDeps({
      connect: () => ({
        initialize: async () => {
          throw new Error("The bridge stopped.");
        },
        tools: async () => [],
        call: async () => ({ text: "", isError: true }),
        close: () => undefined,
      }),
    });
    await expect(
      runApp(
        [
          "--brief",
          "cafe",
          "--upstream",
          "http://127.0.0.1:9/v1",
          "--model",
          "m",
          "--out",
          out,
          "--extension",
          "x",
        ],
        deps,
      ),
    ).rejects.toThrow("The bridge stopped.");
    expect(deps.counts.removed).toBe(1);
  });
});

describe("runScore", () => {
  async function exported() {
    const folder = await tempDir();
    await mkdir(join(folder, "pages"), { recursive: true });
    await writeFile(
      join(folder, "index.html"),
      "<html><head><title>Home</title></head><body><h1>The Little Kettle</h1>01632 960 418</body></html>",
    );
    await writeFile(join(folder, "pages", "menu.html"), "<title>Menu</title>");
    return folder;
  }

  it("scores an exported site: its checks, Site Check's counts, the browser's and the marks", async () => {
    const folder = await exported();
    const out = await tempDir();
    const answers = ["y", "n", "yes"];
    const asked: string[] = [];
    const deps = testDeps({
      ask: async (question) => {
        asked.push(question);
        return answers.shift() ?? "";
      },
      connect: () => ({
        initialize: async () => undefined,
        tools: async () => [],
        call: async () => ({
          text: JSON.stringify({ found: [{ level: "should", places: [1, 2] }] }),
          isError: false,
        }),
        close: () => undefined,
      }),
    });
    await runScore(
      [
        "--brief",
        "cafe",
        "--path",
        "assistant",
        "--export",
        folder,
        "--extension",
        "x",
        "--out",
        out,
      ],
      deps,
    );
    const [row] = await linesOf(join(out, "scores.jsonl"));
    expect(row).toMatchObject({
      brief: "cafe",
      path: "assistant",
      maxTokens: 4096,
      pages: 2,
      pagesAskedFound: 1,
      nameOnHome: true,
      phoneFound: true,
      emailFound: false,
      siteCheck: { should: 2 },
      sidewaysAtPhone: 1,
      marks: { fits: true, suits: false, publish: true },
    });
    expect(deps.counts.removed).toBe(1);
    // The three marks, and no key for the app (AIA-19).
    expect(asked).toHaveLength(3);
    expect(asked.join("")).not.toMatch(/key/i);
  });

  it("scores without Site Check when it can't be asked, and refuses an unknown path", async () => {
    const folder = await exported();
    const out = await tempDir();
    const deps = testDeps({
      connect: () => ({
        initialize: async () => undefined,
        tools: async () => [],
        call: async () => {
          throw new Error("The bridge stopped.");
        },
        close: () => undefined,
      }),
    });
    await runScore(
      ["--brief", "cafe", "--path", "app", "--export", folder, "--extension", "x", "--out", out],
      deps,
    );
    const [row] = await linesOf(join(out, "scores.jsonl"));
    expect(row).toMatchObject({ siteCheck: null, marks: { fits: false } });
    expect(deps.said.join("")).toContain("Site Check couldn't be asked");
    await expect(runScore(["--brief", "cafe", "--path", "chat"], deps)).rejects.toThrow(
      "--path is assistant or app.",
    );
  });
});

describe("report", () => {
  it("prints each run's numbers and each score as Markdown, with the commit measured", async () => {
    const out = await tempDir();
    await writeFile(
      join(out, "cafe-app-4096.jsonl"),
      [
        JSON.stringify({
          kind: "run",
          brief: "cafe",
          path: "app",
          maxTokens: 4096,
          commit: "1a2cf0803",
          at: "2026-12-08T02:00:00.000Z",
          model: "qwen/qwen3-8b",
          upstream: "local",
        }),
        JSON.stringify({
          kind: "call",
          at: "2026-12-08T02:00:01.000Z",
          ms: 30000,
          promptTokens: 5000,
          completionTokens: 4096,
          reasoningTokens: 900,
          finishReason: "length",
          toolCalls: 1,
          largestToolArgsChars: 14000,
          costUsd: null,
          refused: null,
          failed: false,
        }),
        JSON.stringify({
          kind: "loop",
          stop: "token-limit",
          modelCalls: 1,
          toolCalls: 1,
          toolErrors: 0,
          ms: 45000,
        }),
      ].join("\n"),
    );
    await writeFile(
      join(out, "scores.jsonl"),
      `${JSON.stringify({
        kind: "score",
        brief: "cafe",
        path: "app",
        maxTokens: 4096,
        commit: "1a2cf0803",
        at: "2026-12-08T02:10:00.000Z",
        pages: 3,
        pagesAskedFound: 2,
        pagesAsked: 3,
        nameOnHome: true,
        phoneFound: false,
        emailFound: true,
        siteCheck: { should: 2 },
        offComputerRequests: 0,
        sidewaysAtPhone: 1,
        marks: { fits: true, suits: false, publish: true },
      })}\n`,
    );

    const text = await report(out);
    expect(text).toContain("Measured at 1a2cf0803.");
    expect(text).toContain(
      "| cafe | app | 4096 | qwen/qwen3-8b (local) | 1 | 1 | 4096 | 4096 | 900 | 1 | 14000 | 45 | token-limit |",
    );
    expect(text).toContain(
      '| cafe | app | 4096 | 2/3 | yes | no | yes | {"should":2} | 0 | 1 | yny |',
    );
  });

  it("reports a folder with no runs or scores yet", async () => {
    expect(await report(await tempDir())).toContain("Measured at –.");
  });
});

describe("main", () => {
  it("lists the briefs, prints a report, and names the commands for one it doesn't know", async () => {
    const deps = testDeps();
    await main(["list"], deps);
    await main(["report", "--out", await tempDir()], deps);
    expect(deps.said[0]).toBe("cafe: The Little Kettle\n");
    expect(deps.said.at(-1)).toContain("Measured at");
    await expect(main(["build"], deps)).rejects.toThrow(
      "Commands: list, assistant, app, score, report.",
    );
  });

  it("says what it prints through the terminal when given no stand-ins", async () => {
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((text) => {
      written.push(String(text));
      return true;
    });
    try {
      await main(["list"]);
    } finally {
      spy.mockRestore();
    }
    expect(written[0]).toBe("cafe: The Little Kettle\n");
  });
});
