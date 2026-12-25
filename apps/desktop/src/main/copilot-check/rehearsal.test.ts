// The whole check with GitHub's real Copilot program and a made-up GitHub. It runs where the
// program is installed and `WEBFORGE_CHECK_CERTS` names a folder with a made-up `key.pem` and
// `cert.pem`.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MADE_UP, madeUpSignIn, PLANTED_TEXT } from "./rehearsal.js";
import { runCheck } from "./run.js";

const runtimePath = resolve(
  import.meta.dirname,
  "../../../node_modules/@microsoft/copilot-sdk-win32-x64/prebuilds/win32-x64/copilot-runtime.exe",
);
const folder = process.env.WEBFORGE_CHECK_CERTS ?? "";
const folders: string[] = [];
afterAll(() => {
  for (const each of folders) rmSync(each, { recursive: true, force: true, maxRetries: 10 });
});

function rehearse(plant: boolean, stopAt?: string) {
  const signIn = madeUpSignIn();
  const data = mkdtempSync(join(tmpdir(), "check-rehearsal-"));
  folders.push(data);
  const stopping = new AbortController();
  const outcome = runCheck({
    clientId: "made-up-client",
    fetchFn: signIn.fetchFn,
    runtimePath,
    data,
    signal: stopping.signal,
    rehearsal: { folder, plant },
    showCode: () => signIn.approve(),
    step: (text) => {
      if (stopAt !== undefined && text.startsWith(stopAt)) setTimeout(() => stopping.abort(), 300);
    },
  });
  return { outcome, given: signIn.given };
}

describe.skipIf(folder === "" || !existsSync(runtimePath)).concurrent("the rehearsed check", () => {
  it("answers every question", { timeout: 120_000 }, async () => {
    const { outcome, given } = rehearse(false);
    const result = await outcome;
    if (process.env.WEBFORGE_CHECK_SHOW) {
      writeFileSync(process.env.WEBFORGE_CHECK_SHOW, JSON.stringify(result, null, 1));
    }
    expect(result).toMatchObject({ status: "recorded", record: { problems: [] } });
    if (result.status !== "recorded") return;
    const { answers, sessions, requests, hosts, tokensOnDisk } = result.record;
    expect(answers).toMatchObject({
      "refresh works without a secret": "yes",
      "refresh gives two new tokens": "yes",
      "the models are listed": "yes",
      "a reply came": "yes",
      "every request is ours alone": "yes",
      "the runtime's report of the system text matches": "yes",
      "every connection is explained": "yes",
    });
    expect(tokensOnDisk).toMatch(/^no:/);
    expect(sessions).toHaveLength(3);
    for (const session of sessions) expect(session).toMatchObject({ replied: true, toolCalls: 1 });
    expect(new Set(requests.map(({ path }) => path))).toEqual(
      new Set(["/meta", "/chat/completions", "/responses", "/v1/messages"]),
    );
    const answered = requests.map(({ transport, answer }) => `${transport} ${answer}`);
    expect(new Set(answered)).toEqual(new Set(["http 200", "websocket response.completed"]));
    expect(hosts.map(({ host }) => host).sort()).toEqual([
      "api.github.com",
      "api.individual.githubcopilot.com",
    ]);
    const text = JSON.stringify(result);
    for (const secret of [...given, MADE_UP.login, MADE_UP.code, "two pages"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("names a planted fault, and not its text", { timeout: 120_000 }, async () => {
    const result = await rehearse(true).outcome;
    expect(result.status).toBe("recorded");
    if (result.status !== "recorded") return;
    const { answers, requests, hosts, connections } = result.record;
    expect(answers["every request is ours alone"]).toBe("no");
    expect(answers["every connection is explained"]).toBe("no");
    expect(connections).toMatchObject({
      works: true,
      unexplained: [expect.stringMatching(/^\(this computer/)],
    });
    expect(hosts).toContainEqual({ host: "planted.example", seenBy: ["proxy"] });
    expect(requests.some(({ reading }) => reading?.toolsNotOurs.includes("planted_tool"))).toBe(
      true,
    );
    expect(result.record.tokensOnDisk).toBe("yes: 1 files");
    expect(JSON.stringify(result)).not.toContain(PLANTED_TEXT);
  });

  it("stops when the window closes, and records nothing", { timeout: 60_000 }, async () => {
    expect(await rehearse(false, "Sending").outcome).toEqual({ status: "stopped" });
  });
});
