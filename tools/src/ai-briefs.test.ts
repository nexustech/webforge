import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { main, maxTokensOf, report, required, runFile, upstreamOf } from "./ai-briefs.js";

const tempDir = tempDirFactory("ai-briefs-");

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
  it("names a run's file by its brief, path and cap", () => {
    expect(runFile("out", { brief: "cafe", path: "app", maxTokens: 32768 })).toBe(
      join("out", "cafe-app-32768.jsonl"),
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
          ms: 30000,
          promptTokens: 5000,
          completionTokens: 4096,
          reasoningTokens: 900,
          finishReason: "length",
          toolCalls: 1,
          largestToolArgsChars: 14000,
          costUsd: null,
          refused: null,
        }),
        JSON.stringify({
          kind: "loop",
          stop: "done",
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
      "| cafe | app | 4096 | qwen/qwen3-8b (local) | 1 | 1 | 4096 | 4096 | 900 | 1 | 14000 | 45 | done |",
    );
    expect(text).toContain(
      '| cafe | app | 4096 | 2/3 | yes | no | yes | {"should":2} | 0 | 1 | yny |',
    );
  });

  it("reports runs with no scores yet", async () => {
    const out = await tempDir();
    expect(await report(out)).toContain("Measured at –.");
  });
});

describe("main", () => {
  it("lists the briefs, prints a report, and names the commands for one it doesn't know", async () => {
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((text) => {
      written.push(String(text));
      return true;
    });
    try {
      await main(["list"]);
      await main(["report", "--out", await tempDir()]);
    } finally {
      spy.mockRestore();
    }
    expect(written[0]).toBe("cafe: The Little Kettle\n");
    expect(written.at(-1)).toContain("Measured at");
    await expect(main(["build"])).rejects.toThrow("Commands: list, assistant, app, score, report.");
  });
});
