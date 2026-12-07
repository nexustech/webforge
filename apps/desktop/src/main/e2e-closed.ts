import { e2eSwitch } from "./e2e-hooks.js";

/** The line Webforge then writes to stderr, once it has closed and just before it exits. */
export const E2E_CLOSED_LINE = "[webforge] closed";

/**
 * Tells the E2E tests that Webforge has closed: its window is gone and its site saved and closed,
 * so all that's left is Electron tearing the process down. That teardown took up to 80 s on a busy
 * machine (#534), and the tests needn't wait for it. Only in an unpackaged app launched with
 * `WEBFORGE_E2E_CLOSED=1`, as the tests launch it; never in the installed app, nor in `pnpm dev`.
 */
export function announceClosedForE2eTests(
  packaged: boolean,
  env: NodeJS.ProcessEnv = process.env,
  write: (line: string) => void = (line) => process.stderr.write(line),
): void {
  if (e2eSwitch("closed", packaged, env)) write(`${E2E_CLOSED_LINE}\n`);
}
