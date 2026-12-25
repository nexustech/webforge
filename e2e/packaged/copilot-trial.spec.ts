// TRIAL (#2193): never merges.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listPackage } from "@electron/asar";
import { expect, test } from "@playwright/test";
import { desktopVersion } from "../app/launch.js";

const mac = process.platform === "darwin";
const release = join(import.meta.dirname, "../../apps/desktop/release", desktopVersion);
const bundle = mac
  ? join(release, `mac-${process.arch}`, "Webforge.app")
  : join(release, "win-unpacked");
const executable = mac ? join(bundle, "Contents/MacOS/Webforge") : join(bundle, "Webforge.exe");
const resources = mac ? join(bundle, "Contents/Resources") : join(bundle, "resources");

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const show = (command: string, args: string[]) => {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string };
    return `${stdout}${stderr}`;
  }
};
const size = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((file) => statSync(join(dir, file)))
    .reduce((sum, stat) => sum + (stat.isFile() ? stat.size : 0), 0);

test("holds this system's runtime only, outside the asar, and no koffi", () => {
  const inside = listPackage(join(resources, "app.asar"), { isPack: false });
  expect(inside.filter((file) => /koffi|koromix|copilot-sdk-/.test(file))).toEqual([]);
  expect(inside.some((file) => /copilot-sdk/.test(file))).toBe(true);
  expect(readdirSync(join(resources, "copilot/prebuilds"))).toEqual([
    `${process.platform}-${process.arch}`,
  ]);
  console.log(
    "bundle MB",
    size(bundle) / 1e6,
    "runtime MB",
    size(join(resources, "copilot")) / 1e6,
  );
  if (mac) {
    const runtime = join(resources, "copilot/prebuilds", `darwin-${process.arch}`);
    for (const file of readdirSync(runtime))
      console.log(
        file,
        statSync(join(runtime, file)).mode.toString(8),
        show("codesign", ["-dv", "--verbose=2", join(runtime, file)]),
      );
    console.log("whole bundle:", show("codesign", ["--verify", "--deep", "--verbose=2", bundle]));
  }
});

for (const how of ["killed", "quit"] as const) {
  test(`starts the runtime, which ends with the app when it's ${how}`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "webforge-copilot-"));
    const out = join(dir, "report.json");
    const child = spawn(executable, [`--user-data-dir=${join(dir, "user-data")}`], {
      stdio: "ignore",
      env: {
        ...process.env,
        WEBFORGE_TRIAL_COPILOT: out,
        ...(how === "quit" ? { WEBFORGE_TRIAL_QUIT: "1" } : {}),
      },
    });
    const exited = once(child, "exit");
    await expect.poll(() => existsSync(out), { timeout: 50_000 }).toBe(true);
    const report = JSON.parse(readFileSync(out, "utf8"));
    console.log(how, JSON.stringify(report));
    expect(report.error).toBeUndefined();
    expect(report.reply).toBe("Done.");
    if (how === "killed") {
      expect(alive(report.pid)).toBe(true);
      child.kill("SIGKILL");
    }
    await exited;
    const from = performance.now();
    await expect.poll(() => alive(report.pid), { timeout: 10_000, intervals: [50] }).toBe(false);
    console.log(how, "runtime gone after ms", Math.round(performance.now() - from));
  });
}
