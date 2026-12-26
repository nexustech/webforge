import type { ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { setTimeout as answerLate } from "node:timers/promises";
import { type TestInfo, test } from "@playwright/test";

// What a launched Webforge has written, and errors that say it: shared by the app's launcher
// (app/launch.ts), which Playwright's Electron launcher starts, and the packaged app's (cdp-app.ts),
// which starts it over DevTools.

/** The test running, or its hook; undefined outside a test. */
export function runningTest(): TestInfo | undefined {
  try {
    return test.info();
  } catch {
    return undefined;
  }
}

/** How much of main's output a launch keeps, its last characters, to say what it last wrote. */
const OUTPUT_TAIL = 4_000;

/**
 * What `child` writes to stdout and stderr from now on (what it wrote before isn't kept), its last
 * {@link OUTPUT_TAIL} characters: main's `console.info` goes to stdout, its errors to stderr. Each
 * stream is decoded as a whole, so a character split between chunks reads as one. Reading keeps
 * each pipe open for as long as `child` runs, so its writes never meet a closed pipe (#2628). A
 * stream's error, as a pipe can give when the app is ended, is kept in the tail, never thrown.
 */
export function outputTail(child: ChildProcess): () => string {
  let tail = "";
  for (const stream of [child.stdout, child.stderr]) {
    const decoder = new StringDecoder("utf8");
    stream?.on("data", (data: Buffer) => {
      tail = `${tail}${decoder.write(data)}`.slice(-OUTPUT_TAIL);
    });
    stream?.on("error", (error: Error) => {
      tail = `${tail}\n(stream error: ${error.message})`.slice(-OUTPUT_TAIL);
    });
  }
  return () => tail;
}

/**
 * What `work` gives, or `late` if it hasn't answered within `ms`: for a question put to an app
 * that may not answer, such as a main process whose event loop is blocked. The timer never keeps
 * the test's process alive.
 */
export function answerWithin<T>(work: Promise<T>, ms: number, late: T): Promise<T> {
  return Promise.race([work, answerLate(ms, late, { ref: false })]);
}

/**
 * Main's log in the user data folder `userData`, where Electron's logs folder is on Windows and
 * Linux (`main.log`, as `log-file.ts` names it); undefined on macOS, whose logs folder is
 * `~/Library/Logs`, whatever the user data folder.
 */
export function mainLogPath(
  userData: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  return platform === "darwin" ? undefined : join(userData, "logs", "main.log");
}

/** The crash reports main has written in the user data folder `userData`, as paths. */
export function crashReportFiles(userData: string): string[] {
  const dir = join(userData, "crash-reports");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => join(dir, name));
}

/**
 * The crash reports in the user data folder `userData`, a line each: its file's name, then what
 * went, how (Electron's reason, for a process that did), its exit code, and the error's name and
 * first stack frame, as far as it has them. For a test that expects none: CI keeps no report, so a
 * failure that gave only the file's name couldn't be traced (#2943).
 */
export function crashReportLines(userData: string): string[] {
  return crashReportFiles(userData).map((file) => {
    try {
      const report = JSON.parse(readFileSync(file, "utf8")) as {
        process?: string;
        kind?: string;
        exitCode?: number;
        error?: { name?: string; stack?: readonly string[] };
      };
      const said = [
        report.process,
        report.kind,
        report.exitCode === undefined ? undefined : `exit code ${report.exitCode}`,
        report.error?.name,
        report.error?.stack?.[0],
      ];
      return `${basename(file)}: ${said.filter((part) => part !== undefined).join(" ")}`;
    } catch {
      return `${basename(file)}: (unreadable)`;
    }
  });
}

/**
 * `error` with `said` added to its message and stack, so a CI log shows it, and `said` attached to
 * the running test as `name`.
 */
export async function sayingInError(error: Error, name: string, said: string): Promise<Error> {
  // Never in the way of the error: an attach can fail once the test has timed out.
  await runningTest()
    ?.attach(name, { body: said, contentType: "text/plain" })
    .catch(() => undefined);
  // The stack too: Playwright's reporter prints the message as the stack has it.
  const before = error.message;
  error.message = `${before}\n${said}`;
  // A function, so a `$&` or `$'` in main's output is taken as text, not a pattern.
  const after = error.message;
  if (error.stack?.includes(before)) error.stack = error.stack.replace(before, () => after);
  return error;
}
