// Trial 5.63 (#2177): DG-4's briefs, built by a model and scored, by hand. A site from a
// description, measured: whether a whole site fits one reply, and how good the result is.
//
// Usage (the root "ai-briefs" script; run by hand, never in CI):
//   pnpm ai-briefs list
//   pnpm ai-briefs assistant --brief <id> --upstream <url|openrouter> --model <id> --out <dir>
//       Starts the recording proxy for the assistant: point the assistant's endpoint ("a server of
//       your own") at the address it prints, open a blank site, and paste the brief it prints.
//   pnpm ai-briefs app --brief <id> --extension <file.mcpb> --upstream <url|openrouter>
//       --model <id> --out <dir> [--max-tokens 4096|32768]
//       Runs a model as an AI app, through Webforge's own bridge from a paired app's extension.
//   pnpm ai-briefs score --brief <id> --path assistant|app --max-tokens <n> --export <folder>
//       --extension <file.mcpb> --out <dir>
//       Scores an exported site: the checks a script can make, Site Check, and three marks asked.
//   pnpm ai-briefs report --out <dir>
//       Prints every run's numbers and scores as Markdown, to post on #2177 and #2087.
//
// `--upstream openrouter` asks for the key, hidden, and needs `--cost-cap <dollars>`; the model's
// price comes from OpenRouter's list of models. The key is held in memory only. Each run has a file
// of its own, and holds numbers only: never a prompt, a reply or the site's text.

import { execFileSync } from "node:child_process";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import {
  autoScore,
  BRIEFS,
  briefOf,
  type ExportedPage,
  PERSON_MARKS,
  type RunHeader,
  readScores,
  type ScoreRow,
  scoreRowSchema,
  siteCheckLevels,
  summarise,
} from "@webforge/tools/lib/ai-briefs";
import { optionIn } from "@webforge/tools/lib/args";
import {
  type Bridge,
  connect,
  type McpClient,
  unpackExtension,
} from "@webforge/tools/lib/mcp-client";
import { runModelLoop } from "@webforge/tools/lib/model-loop";
import {
  type CallRecord,
  createRecordingProxy,
  type Price,
} from "@webforge/tools/lib/recording-proxy";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

/**
 * The assistant's limits (`REPLY_CAPS`, assistant-loop.ts); the higher output cap the trial also
 * measures.
 */
export const ASSISTANT_CAPS = { toolCalls: 25, modelCalls: 12, maxTokens: 4096 } as const;
export const HIGH_MAX_TOKENS = 32_768;
/** How long one brief may run, so a model that loops ends. */
export const TIME_MS = 10 * 60_000;

const OPENROUTER = "https://openrouter.ai/api/v1";

/** Where a model is reached, and what the proxy adds to each call. */
export type Upstream = {
  readonly kind: "local" | "openrouter";
  readonly base: string;
  readonly costCapUsd?: number;
};

/** The upstream `--upstream` and `--cost-cap` name, or why they can't be used. */
export function upstreamOf(args: readonly string[]): Upstream {
  const given = optionIn(args, "--upstream");
  if (given === undefined) throw new Error("Name the model's server with --upstream.");
  if (given === "openrouter") {
    const cap = Number(optionIn(args, "--cost-cap"));
    if (!(cap > 0)) throw new Error("OpenRouter needs --cost-cap <dollars>, more than 0.");
    return { kind: "openrouter", base: OPENROUTER, costCapUsd: cap };
  }
  if (!/^https?:\/\//.test(given)) throw new Error(`--upstream ${given} isn't an address.`);
  return { kind: "local", base: given };
}

/** The value of a required option, or an error naming it. */
export function required(args: readonly string[], name: string): string {
  const value = optionIn(args, name);
  if (value === undefined) throw new Error(`Give ${name}.`);
  return value;
}

/** `--max-tokens`, which is the assistant's 4096 unless the trial's higher cap is asked for. */
export function maxTokensOf(args: readonly string[]): number {
  const given = optionIn(args, "--max-tokens");
  if (given === undefined) return ASSISTANT_CAPS.maxTokens;
  const value = Number(given);
  if (value !== ASSISTANT_CAPS.maxTokens && value !== HIGH_MAX_TOKENS) {
    throw new Error(`--max-tokens is ${ASSISTANT_CAPS.maxTokens} or ${HIGH_MAX_TOKENS}.`);
  }
  return value;
}

/**
 * The run's own file: by brief, path, cap, model and when it started, so a second run of a brief
 * never adds to the first's.
 */
export const runFile = (
  out: string,
  header: Pick<RunHeader, "brief" | "path" | "maxTokens" | "model" | "at">,
) => {
  const model = header.model.replace(/[^A-Za-z0-9.-]+/g, "_");
  const at = header.at.replace(/[:.]/g, "-");
  return join(out, `${header.brief}-${header.path}-${header.maxTokens}-${model}-${at}.jsonl`);
};

/** A price as OpenRouter writes it, a string of dollars; anything but a finite 0 or more fails. */
const usd = z.coerce.number().pipe(z.number().finite().nonnegative());

const listSchema = z.object({
  data: z.array(z.object({ id: z.string(), pricing: z.unknown() })),
});

const pricingSchema = z.object({ prompt: usd, completion: usd, request: usd.optional() });

/** `model`'s price from OpenRouter's list of models, which needs no key. */
export async function openRouterPrice(model: string, get: typeof fetch): Promise<Price> {
  const answer = await get(`${OPENROUTER}/models`);
  if (!answer.ok) throw new Error("OpenRouter's list of models couldn't be read.");
  const found = listSchema.parse(await answer.json()).data.find((each) => each.id === model);
  if (found === undefined) throw new Error(`OpenRouter has no model ${model}.`);
  // A router such as openrouter/auto lists -1: its price isn't known, so no cap can hold it.
  const pricing = pricingSchema.safeParse(found.pricing);
  if (!pricing.success) throw new Error(`${model} has no fixed price, so no cost cap can hold it.`);
  return {
    promptUsdPerToken: pricing.data.prompt,
    completionUsdPerToken: pricing.data.completion,
    requestUsd: pricing.data.request ?? 0,
  };
}

/** What the commands reach the world through, so a test can stand in for each. */
export type Deps = {
  /** Asks a question on the terminal; with `hidden`, what's typed isn't shown. */
  readonly ask: (question: string, hidden?: boolean) => Promise<string>;
  readonly say: (text: string) => void;
  readonly commit: () => string;
  readonly now: () => number;
  readonly fetch: typeof fetch;
  readonly readFile: (path: string) => Promise<Uint8Array>;
  readonly unpackExtension: (archive: Uint8Array) => Promise<Bridge>;
  readonly connect: (
    bridge: Bridge,
    key: string,
  ) => Pick<McpClient, "initialize" | "tools" | "call" | "close">;
  readonly openFromDisk: (
    folder: string,
    pages: readonly ExportedPage[],
  ) => Promise<{ offComputerRequests: number; sidewaysAtPhone: number }>;
  /** The port the assistant's proxy listens on: 11500, or any free one in a test. */
  readonly assistantPort: number;
};

async function askOnTerminal(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({
    input: process.stdin,
    output: hidden ? silent : process.stdout,
    terminal: hidden,
  });
  const answer = await new Promise<string>((resolve) => lines.question("", resolve));
  lines.close();
  if (hidden) process.stdout.write("\n");
  return answer.trim();
}

/** Opens each page from disk at a phone's width with the network refused. */
async function openWithPlaywright(folder: string, pages: readonly ExportedPage[]) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    let offComputerRequests = 0;
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("file:") || url.startsWith("data:")) return route.continue();
      offComputerRequests += 1;
      return route.abort();
    });
    let sidewaysAtPhone = 0;
    const page = await context.newPage();
    for (const each of pages) {
      await page.goto(pathToFileURL(join(folder, each.file)).href, { waitUntil: "load" });
      // A string, so the page's own `document` isn't typed here: the tools have no DOM types.
      const sideways =
        (await page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")) ===
        true;
      if (sideways) sidewaysAtPhone += 1;
    }
    return { offComputerRequests, sidewaysAtPhone };
  } finally {
    await browser.close();
  }
}

const REAL_DEPS: Deps = {
  ask: askOnTerminal,
  say: (text) => process.stdout.write(text),
  commit: () => execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(),
  now: Date.now,
  fetch,
  readFile: (path) => readFile(path),
  unpackExtension,
  connect,
  openFromDisk: openWithPlaywright,
  assistantPort: 11500,
};

const writeLine = (file: string, line: object) => appendFile(file, `${JSON.stringify(line)}\n`);

/** Starts the proxy for `upstream` on 127.0.0.1, recording into `file`; resolves to its address. */
async function startProxy(
  deps: Deps,
  upstream: Upstream,
  model: string,
  file: string,
  port: number,
) {
  const openRouter = upstream.kind === "openrouter";
  const price = openRouter ? await openRouterPrice(model, deps.fetch) : undefined;
  const key = openRouter ? await deps.ask("OpenRouter key (hidden): ", true) : "";
  if (openRouter && key === "") throw new Error("No OpenRouter key was given: nothing was sent.");
  let written = Promise.resolve();
  const server = createRecordingProxy({
    upstream: upstream.base,
    ...(key ? { headers: { authorization: `Bearer ${key}` } } : {}),
    askCost: openRouter,
    ...(upstream.costCapUsd === undefined ? {} : { costCapUsd: upstream.costCapUsd }),
    ...(price === undefined ? {} : { price, model }),
    record: (call: CallRecord) => {
      // One after another, so the run's last line follows its calls.
      written = written.then(() => writeLine(file, call));
      const note = call.refused ? " (refused: the cost cap)" : call.failed ? " (failed)" : "";
      deps.say(
        `  call: ${call.completionTokens ?? "?"} tokens out, ${call.toolCalls} tool calls, ` +
          `${call.finishReason ?? "?"}${note}\n`,
      );
    },
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    server,
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    /** Resolves once every call so far is written. */
    written: () => written,
  };
}

/** The run's header, its file, and its folder made. */
async function startRun(
  deps: Deps,
  args: readonly string[],
  path: "assistant" | "app",
  maxTokens: number,
) {
  const brief = briefOf(required(args, "--brief"));
  const upstream = upstreamOf(args);
  const out = required(args, "--out");
  await mkdir(out, { recursive: true });
  const header: RunHeader = {
    kind: "run",
    brief: brief.id,
    path,
    maxTokens,
    commit: deps.commit(),
    at: new Date(deps.now()).toISOString(),
    model: required(args, "--model"),
    upstream: upstream.kind,
  };
  return { brief, upstream, header, file: runFile(out, header) };
}

export async function runAssistant(args: readonly string[], deps: Deps = REAL_DEPS) {
  const { brief, upstream, header, file } = await startRun(
    deps,
    args,
    "assistant",
    ASSISTANT_CAPS.maxTokens,
  );
  await writeLine(file, header);
  const port = Number(optionIn(args, "--port") ?? deps.assistantPort);
  const proxy = await startProxy(deps, upstream, header.model, file, port);
  try {
    deps.say(
      `\nIn Webforge: set the assistant's endpoint to a server of your own at ${proxy.base}, ` +
        `model ${header.model}, open a blank site, and send this as one message:\n\n` +
        `${brief.description}\n\n`,
    );
    const stop = await deps.ask(
      "When the reply has ended, say how (done, token-limit, tool-cap, model-call-cap, error): ",
    );
    await proxy.written();
    const summary = summarise((await readFile(file, "utf8")).split("\n"));
    await writeLine(file, {
      kind: "loop",
      stop: stop || "unknown",
      modelCalls: summary.calls,
      toolCalls: summary.toolCalls,
      toolErrors: 0,
      ms: summary.seconds * 1000,
    });
    deps.say(`Recorded in ${file}.\n`);
  } finally {
    proxy.server.close();
  }
}

export async function runApp(args: readonly string[], deps: Deps = REAL_DEPS) {
  const { brief, upstream, header, file } = await startRun(deps, args, "app", maxTokensOf(args));
  const archive = await deps.readFile(required(args, "--extension"));
  const appKey = await deps.ask("The paired app's key from Webforge (hidden): ", true);
  let bridge: Bridge | undefined;
  let client: ReturnType<Deps["connect"]> | undefined;
  let proxy: Awaited<ReturnType<typeof startProxy>> | undefined;
  try {
    bridge = await deps.unpackExtension(archive);
    proxy = await startProxy(deps, upstream, header.model, file, 0);
    client = deps.connect(bridge, appKey);
    await writeLine(file, header);
    const instructions = await client.initialize();
    const tools = await client.tools();
    deps.say(
      `Running ${brief.id} with ${tools.length} tools; when Webforge shows the new site's brief, ` +
        "create the site.\n",
    );
    const started = deps.now();
    const connected = client;
    const result = await runModelLoop({
      base: proxy.base,
      model: header.model,
      instructions,
      brief: brief.description,
      tools,
      callTool: (name, input) => connected.call(name, input),
      caps: { ...ASSISTANT_CAPS, maxTokens: header.maxTokens, timeMs: TIME_MS },
      fetch: deps.fetch,
      now: deps.now,
    });
    await proxy.written();
    await writeLine(file, { kind: "loop", ...result, ms: deps.now() - started });
    deps.say(`Ended: ${result.stop}. Recorded in ${file}.\n`);
  } finally {
    client?.close();
    proxy?.server.close();
    await bridge?.remove();
  }
}

/** Every `.html` file under `folder`, read in memory, named from the folder. */
async function exportedPages(folder: string): Promise<ExportedPage[]> {
  const files = (await readdir(folder, { recursive: true })).filter((file) =>
    file.endsWith(".html"),
  );
  return Promise.all(
    files.map(async (file) => ({
      file: relative(folder, join(folder, file)).replaceAll("\\", "/"),
      html: await readFile(join(folder, file), "utf8"),
    })),
  );
}

export async function runScore(args: readonly string[], deps: Deps = REAL_DEPS) {
  const brief = briefOf(required(args, "--brief"));
  const path = required(args, "--path");
  if (path !== "assistant" && path !== "app") throw new Error("--path is assistant or app.");
  const folder = required(args, "--export");
  const out = required(args, "--out");
  const pages = await exportedPages(folder);
  const archive = await deps.readFile(required(args, "--extension"));
  const appKey = await deps.ask("The paired app's key from Webforge (hidden): ", true);
  let siteCheck: Record<string, number> | null = null;
  let bridge: Bridge | undefined;
  let client: ReturnType<Deps["connect"]> | undefined;
  try {
    bridge = await deps.unpackExtension(archive);
    client = deps.connect(bridge, appKey);
    await client.initialize();
    siteCheck = siteCheckLevels((await client.call("runSiteCheck", {})).text);
  } catch (error) {
    deps.say(`Site Check couldn't be asked (${messageOf(error)}); it's left out of the score.\n`);
  } finally {
    client?.close();
    await bridge?.remove();
  }
  const opened = await deps.openFromDisk(folder, pages);
  deps.say("Open the site in Webforge's preview, and answer y or n:\n");
  const marks: Record<string, boolean> = {};
  for (const mark of PERSON_MARKS) {
    marks[mark.key] = (await deps.ask(`  ${mark.question} `)).toLowerCase().startsWith("y");
  }
  const row: ScoreRow = scoreRowSchema.parse({
    kind: "score",
    brief: brief.id,
    path,
    maxTokens: maxTokensOf(args),
    commit: deps.commit(),
    at: new Date(deps.now()).toISOString(),
    ...autoScore(brief, pages),
    siteCheck,
    ...opened,
    marks,
  });
  await mkdir(out, { recursive: true });
  await writeLine(join(out, "scores.jsonl"), row);
  deps.say(`Scored ${brief.id} (${path}) into ${join(out, "scores.jsonl")}.\n`);
}

/** The runs and scores in `out`, as Markdown tables. */
export async function report(out: string): Promise<string> {
  const files = (await readdir(out)).filter(
    (file) => file.endsWith(".jsonl") && file !== "scores.jsonl",
  );
  const runs = await Promise.all(
    files
      .sort()
      .map(async (file) => summarise((await readFile(join(out, file), "utf8")).split("\n"))),
  );
  const scores = readScores(await readFile(join(out, "scores.jsonl"), "utf8").catch(() => ""));
  const runRows = runs.map(
    (run) =>
      `| ${run.brief} | ${run.path} | ${run.maxTokens} | ${run.model} (${run.upstream}) | ${run.calls} | ` +
      `${run.toolCalls} | ${run.completionTokens} | ${run.largestCompletion} | ${run.reasoningTokens} | ` +
      `${run.cutAtCap} | ${run.largestToolArgsChars} | ${run.seconds.toFixed(0)} | ${run.stop ?? "–"} |`,
  );
  const scoreRows = scores.map(
    (row) =>
      `| ${row.brief} | ${row.path} | ${row.maxTokens} | ${row.pagesAskedFound}/${row.pagesAsked} | ` +
      `${row.nameOnHome ? "yes" : "no"} | ${row.phoneFound ? "yes" : "no"} | ` +
      `${row.emailFound ? "yes" : "no"} | ${row.siteCheck ? JSON.stringify(row.siteCheck) : "–"} | ` +
      `${row.offComputerRequests} | ${row.sidewaysAtPhone} | ` +
      `${PERSON_MARKS.map((mark) => (row.marks[mark.key] ? "y" : "n")).join("")} |`,
  );
  const commits = [...new Set([...runs, ...scores].map((each) => each.commit))].join(", ");
  return [
    `Measured at ${commits || "–"}.`,
    "",
    "| Brief | Path | Cap | Model | Calls | Tool calls | Tokens out | Largest out | Thinking | Cut at cap | Largest plan (chars) | Seconds | Ended |",
    "| --- | --- | --: | --- | --: | --: | --: | --: | --: | --: | --: | --: | --- |",
    ...runRows,
    "",
    "| Brief | Path | Cap | Pages asked | Name | Phone | Email | Site Check | Off-computer requests | Sideways at phone | Marks |",
    "| --- | --- | --: | --- | --- | --- | --- | --- | --: | --: | --- |",
    ...scoreRows,
  ].join("\n");
}

/** Runs a command; the interactive ones (`assistant`, `app`, `score`) need a person and Webforge. */
export async function main(args: readonly string[], deps: Deps = REAL_DEPS) {
  const [command, ...rest] = args;
  if (command === "list") {
    for (const brief of BRIEFS) deps.say(`${brief.id}: ${brief.name}\n`);
  } else if (command === "assistant") await runAssistant(rest, deps);
  else if (command === "app") await runApp(rest, deps);
  else if (command === "score") await runScore(rest, deps);
  else if (command === "report") deps.say(`${await report(required(rest, "--out"))}\n`);
  else throw new Error("Commands: list, assistant, app, score, report.");
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${messageOf(error)}\n`);
    process.exitCode = 1;
  });
}
