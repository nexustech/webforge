import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The program {@link fakeRuntime} starts in place of Copilot's runtime (6.37c): it speaks the SDK's
 * protocol over the pipe (JSON-RPC, each message with its length before it), as much of it as the
 * assistant uses, and does what the test's plan says. Node runs this file itself, so it imports
 * nothing of Webforge's.
 */

/** What the program does. Read again at each request, so a test may change it part way through. */
export type RuntimePlan = {
  /** `exits` at once, as one that's blocked; `hangs`, and never answers. */
  readonly start?: "exits" | "hangs";
  /** Asked to stop, or whether it still runs, it says nothing, and goes on when its pipe closes. */
  readonly deaf?: boolean;
  /** Its list of models, or `refused`. */
  readonly models?: readonly unknown[] | "refused" | "hangs";
};

/** What the program notes of itself, a line each: its start first, then each request. */
export type RuntimeNote =
  | {
      readonly pid: number;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly folder: string;
    }
  | { readonly method: string; readonly params: unknown };

/** The files, in the program's own folder, that a test and it share. */
export const PLAN_FILE = "plan.json";
export const NOTES_FILE = "notes.jsonl";

type Message = { readonly id?: number; readonly method?: string; readonly params?: unknown };

/** Runs the program, its plan and notes in `dir`. */
export function runFakeRuntime(dir: string): void {
  const plan = (): RuntimePlan => JSON.parse(readFileSync(join(dir, PLAN_FILE), "utf8"));
  const note = (line: RuntimeNote) =>
    appendFileSync(join(dir, NOTES_FILE), `${JSON.stringify(line)}\n`);
  note({ pid: process.pid, args: process.argv.slice(2), env: process.env, folder: process.cwd() });
  if (plan().start === "exits") {
    // The SDK puts what a program last wrote in its error's message: never ours to log.
    process.stderr.write("MADE-UP-LAST-WORDS\n");
    process.exit(1);
  }

  const send = (message: object) => {
    const text = JSON.stringify({ jsonrpc: "2.0", ...message });
    process.stdout.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  };
  const answer = ({ id, method = "", params }: Message) => {
    note({ method, params });
    const now = plan();
    const reply = (result: unknown) => send({ id, result });
    if (now.start === "hangs") return;
    if (now.deaf === true && method !== "connect" && method !== "sessionFs.setProvider") return;
    switch (method) {
      case "connect":
        return reply({ ok: true, protocolVersion: 4, version: "0.0.0" });
      case "ping":
        return reply({ message: "", timestamp: new Date().toISOString(), protocolVersion: 4 });
      case "sessionFs.setProvider":
        return reply({ success: true });
      case "models.list":
        if (now.models === "hangs") return;
        if (now.models === "refused") {
          return send({ id, error: { code: -32603, message: "MADE-UP-REFUSAL" } });
        }
        return reply({ models: now.models ?? [] });
      case "runtime.shutdown":
        return reply({});
      default:
        return send({ id, error: { code: -32601, message: `Unhandled method ${method}` } });
    }
  };

  let waiting = Buffer.alloc(0);
  process.stdin.on("data", (part: Buffer) => {
    waiting = Buffer.concat([waiting, part]);
    for (;;) {
      const head = waiting.indexOf("\r\n\r\n");
      if (head < 0) return;
      const length = Number(/Content-Length: (\d+)/i.exec(waiting.toString("utf8", 0, head))?.[1]);
      const end = head + 4 + length;
      if (waiting.length < end) return;
      const message: Message = JSON.parse(waiting.toString("utf8", head + 4, end));
      waiting = waiting.subarray(end);
      if (message.method !== undefined) answer(message);
    }
  });
  process.stdin.on("end", () => {
    if (plan().deaf !== true) process.exit(0);
  });
  // A deaf one outlives its pipe.
  setInterval(() => undefined, 60_000);
}

/** Writes `plan` where the program in `dir` reads it. */
export const writePlan = (dir: string, plan: RuntimePlan): void =>
  writeFileSync(join(dir, PLAN_FILE), JSON.stringify(plan));
