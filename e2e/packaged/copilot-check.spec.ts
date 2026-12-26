// THE CHECK (#2865): never merges. The packaged program, rehearsed with a made-up GitHub: its real
// window, buttons and record. `WEBFORGE_CHECK_CERTS` names a folder with a made-up `key.pem` and
// `cert.pem`, and `WEBFORGE_CHECK_PROGRAM` the program's folder when it isn't the one just built.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { listPackage } from "@electron/asar";
import { chromium, expect, type Page, test } from "@playwright/test";
import { desktopVersion } from "../app/launch.js";

const program =
  process.env.WEBFORGE_CHECK_PROGRAM ??
  join(import.meta.dirname, "../../apps/desktop/release", desktopVersion, "win-unpacked");
const place = dirname(program);
const executable = join(program, "Webforge Copilot check.exe");
const certificates = process.env.WEBFORGE_CHECK_CERTS ?? "";
const record = join(place, "record.json");
const data = join(place, "check-data");

/** The runtimes started from this program, by Windows' own list. */
const runtimes = () =>
  spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `@(Get-Process copilot-runtime -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${program}*' }).Count`,
    ],
    { encoding: "utf8" },
  ).stdout.trim();

let started: ChildProcess | undefined;

/**
 * The window, read and clicked through the browser's own protocol: the program cancels each button's
 * navigation, and Playwright's locators then wait for it for ever.
 */
async function windowOf(page: Page) {
  const session = await page.context().newCDPSession(page);
  const evaluate = async (expression: string): Promise<unknown> =>
    (await session.send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
  return {
    text: (id: string) => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`),
    press: async (id: string) => {
      const at = `document.getElementById(${JSON.stringify(id)})?.getBoundingClientRect()`;
      await expect.poll(() => evaluate(`${at}?.width ?? 0`)).toBeGreaterThan(0);
      const x = Number(await evaluate(`${at}.x + ${at}.width / 2`));
      const y = Number(await evaluate(`${at}.y + ${at}.height / 2`));
      for (const type of ["mousePressed", "mouseReleased"] as const) {
        await session.send("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          button: "left",
          clickCount: 1,
        });
      }
    },
  };
}

/** Whether a file the program left holds the made-up account's name, a token or the code. */
const leftAnything = () =>
  readdirSync(data, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .some((entry) =>
      /made-up-(person|access|refresh)|MADE-UPCD/.test(
        readFileSync(join(entry.parentPath, entry.name), "latin1"),
      ),
    );

async function open(env: Record<string, string>) {
  const port = 41_000 + Math.floor(Math.random() * 20_000);
  const child = spawn(executable, [`--remote-debugging-port=${port}`], {
    stdio: "ignore",
    env: { ...process.env, ...env },
  });
  started = child;
  const exited = once(child, "exit");
  let page: Page | undefined;
  await expect(async () => {
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    page = browser.contexts().flatMap((context) => context.pages())[0];
    expect(page).toBeDefined();
  }).toPass({ timeout: 40_000 });
  if (page === undefined) throw new Error("no window");
  return { page, exited, ...(await windowOf(page)) };
}
const rehearsal = { WEBFORGE_CHECK_REHEARSAL: certificates };

test.beforeEach(() => {
  rmSync(record, { force: true });
  rmSync(data, { recursive: true, force: true, maxRetries: 10 });
});
// A test that failed leaves its program open, which would hold the next one's files.
test.afterEach(async () => {
  if (started !== undefined && started.exitCode === null) {
    const ended = once(started, "exit");
    started.kill();
    await ended;
  }
  started = undefined;
});
test.setTimeout(150_000);

test("holds this system's runtime only, and nothing to sign in with", () => {
  const inside = listPackage(join(program, "resources/app.asar"), { isPack: false });
  expect(inside.filter((file) => /koffi|koromix|copilot-sdk-/.test(file))).toEqual([]);
  expect(readdirSync(join(program, "resources/copilot/prebuilds"))).toEqual(["win32-x64"]);
});

test("isn't ready without a Client ID", async () => {
  test.skip(existsSync(join(place, "client-id.txt")), "it has one");
  const { page, exited, text } = await open({});
  await expect.poll(() => text("title")).toBe("Not ready yet");
  await page.close();
  await exited;
});

test("signs in, checks, shows the record and saves it", async () => {
  const { page, exited, text, press } = await open(rehearsal);
  await expect.poll(() => text("title"), { timeout: 30_000 }).toBe("Type this code at GitHub");
  await expect.poll(() => text("code")).toBe("MADE-UPCD");
  await press("github");
  await expect
    .poll(() => text("title"), {
      timeout: 100_000,
    })
    .toBe("This is everything it recorded");
  expect(existsSync(record)).toBe(false);
  await press("save");
  await expect.poll(() => text("title")).toBe("Saved");
  const written = readFileSync(record, "utf8");
  const saved = JSON.parse(written);
  expect(saved.problems).toEqual([]);
  expect(saved.answers).toMatchObject({
    "a reply came": "yes",
    "every request is ours alone": "yes",
    "every connection is explained": "yes",
  });
  expect(saved.sessions).toHaveLength(3);
  expect(saved.tokensOnDisk).toMatch(/^no:/);
  expect(written).not.toMatch(/made-up-(access|refresh)|MADE-UP|made-up-person/);
  await page.close();
  await exited;
  expect(runtimes()).toBe("0");
  expect(existsSync(join(data, "run"))).toBe(false);
  expect(leftAnything()).toBe(false);
});

test("closing the window part-way ends everything and saves nothing", async () => {
  const { page, exited, text, press } = await open(rehearsal);
  await press("github");
  // The made-up replies come at once, so it may already be in the seconds it watches after them.
  await expect
    .poll(() => text("text"), { timeout: 60_000, intervals: [50] })
    .toMatch(/Sending a made-up message|Watching for a few seconds/);
  expect(runtimes()).not.toBe("0");
  await page.close();
  await exited;
  await expect.poll(runtimes, { timeout: 10_000 }).toBe("0");
  expect(existsSync(record)).toBe(false);
  expect(existsSync(join(data, "run"))).toBe(false);
  expect(leftAnything()).toBe(false);
});
