// TRIAL (#2193): never merges. Starts the Copilot runtime in the packaged app, has it answer a
// message from a stand-in model on the loopback, with no sign-in, and writes down what happened.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import type { App } from "electron";

const SYSTEM = "You are the test assistant.";

export async function copilotTrial(app: App): Promise<void> {
  const out = process.env.WEBFORGE_TRIAL_COPILOT ?? "";
  const report: Record<string, unknown> = { packaged: app.isPackaged, electron: process.versions };
  const requests: { body: unknown }[] = [];
  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (part) => {
      raw += part;
    });
    request.on("end", () => {
      requests.push({ body: JSON.parse(raw) });
      const chunk = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const call = [
        {
          index: 0,
          id: "call_1",
          type: "function",
          function: { name: "change_page", arguments: "{}" },
        },
      ];
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(
        requests.length === 1
          ? `${chunk({ role: "assistant", tool_calls: call }, null)}${chunk({}, "tool_calls")}data: [DONE]\n\n`
          : `${chunk({ role: "assistant", content: "Done." }, null)}${chunk({}, "stop")}data: [DONE]\n\n`,
      );
    });
  });
  try {
    await app.whenReady();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const run = join(app.getPath("userData"), "copilot-run");
    for (const each of ["home", "user", "temp", "work"])
      mkdirSync(join(run, each), { recursive: true });
    const target = `${process.platform}-${process.arch}`;
    const path = join(
      process.resourcesPath,
      "copilot",
      "prebuilds",
      target,
      process.platform === "win32" ? "copilot-runtime.exe" : "copilot-runtime",
    );
    const user = join(run, "user");
    const temp = join(run, "temp");
    const startedAt = performance.now();
    const client = new CopilotClient({
      mode: "empty",
      runtime: RuntimeConnection.forSpawnedStdio({
        path,
        baseDirectory: join(run, "home"),
        workingDirectory: join(run, "work"),
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: "/usr/bin:/bin",
          HOME: user,
          USERPROFILE: user,
          APPDATA: user,
          LOCALAPPDATA: user,
          TEMP: temp,
          TMP: temp,
          TMPDIR: temp,
        },
      }),
      github: { useLoggedInUser: false },
      observability: { logLevel: "none" },
    });
    await client.start();
    report.startMs = Math.round(performance.now() - startedAt);
    report.pid = (client as unknown as { cliProcess?: { pid?: number } }).cliProcess?.pid;
    report.status = await client.getStatus();
    report.auth = await client.getAuthStatus();
    const session = await client.createSession({
      model: "standin/m",
      workingDirectory: join(run, "work"),
      systemMessage: { mode: "replace", content: SYSTEM },
      inference: {
        providers: [
          {
            name: "standin",
            type: "openai",
            baseUrl: `http://127.0.0.1:${port}/v1`,
            apiKey: "made-up",
          },
        ],
        models: [{ id: "m", provider: "standin" }],
      },
      tools: {
        availableTools: ["custom:change_page"],
        definitions: [
          {
            name: "change_page",
            description: "d",
            parameters: { type: "object", properties: {} },
            handler: () => "ok",
          },
        ],
      },
      events: { streaming: true },
      github: { telemetryEnabled: false, capi: { enabled: false } },
      permissions: { onRequest: () => ({ kind: "approve-once" }) },
    });
    const reply = await session.sendAndWait({ prompt: "go" }, 30_000);
    report.reply = reply?.data.content;
    report.firstReplyMs = Math.round(performance.now() - startedAt);
    report.requests = requests;
  } catch (error) {
    report.error = String(error);
  }
  // The runtime is left running on purpose: what ends it is what's asked.
  writeFileSync(out, JSON.stringify(report, null, 1));
  if (process.env.WEBFORGE_TRIAL_QUIT === "1") setTimeout(() => app.quit(), 1_000);
}
