import { execFileSync } from "node:child_process";
import type { WebforgeApp } from "./launch.js";

/**
 * Presses a key as a person does, through macOS: "z" with Cmd held. The menu bar gets it, which
 * Playwright's own presses never reach. macOS only, and in CI only, as it asks a person to allow
 * them.
 */
export async function pressForReal(app: WebforgeApp, key: string, held: string): Promise<void> {
  await app.evaluate(({ app: self, BrowserWindow }) => {
    self.focus({ steal: true });
    BrowserWindow.getAllWindows()[0]?.focus();
  });
  const script = `tell application "System Events" to keystroke "${key}" using ${held}`;
  execFileSync("osascript", ["-e", script], { timeout: 30_000 });
}
