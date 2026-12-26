// THE CHECK (#2865): never merges. The product owner's signed-in check of GitHub Copilot: a window,
// a sign-in kept in memory only, and a record they read before it's saved. It never opens the
// editor or a site, and starts no crash reporter, as a crash report holds the program's memory.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, clipboard, net, shell } from "electron";
import { madeUpSignIn } from "./rehearsal.js";
import { type CheckRecord, runCheck } from "./run.js";
import { openWindow, type View } from "./window.js";

const GITHUB = "https://github.com/login/device";
/** The folder with the program's folder, the Client ID and the record in it. */
const place = join(dirname(process.execPath), "..");
const data = join(place, "check-data");

/** Set before anything is written: the check's own folder, never the installed app's. */
export function prepare(): void {
  app.setPath("userData", data);
  app.setPath("crashDumps", join(data, "no-crash-dumps"));
  app.commandLine.appendSwitch("disable-breakpad");
  app.commandLine.appendSwitch("disable-crash-reporter");
  app.disableHardwareAcceleration();
}

/** The Client ID, from `client-id.txt` beside the program's folder; it's public. */
function clientIdIn(folder: string): string | undefined {
  try {
    const id = readFileSync(join(folder, "client-id.txt"), "utf8").trim();
    return /^[A-Za-z0-9.]{10,60}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** The record's main points in words, above the whole of it. */
const inWords = (record: CheckRecord) => [
  ...Object.entries(record.answers).map(([what, answer]) => `${what}: ${answer}`),
  `addresses contacted: ${record.hosts.map(({ host }) => host).join(", ") || "none"}`,
  `tokens found in the program's files: ${record.tokensOnDisk}`,
];

export async function startCheck(): Promise<void> {
  await app.whenReady();
  const folder = process.env.WEBFORGE_CHECK_REHEARSAL;
  const rehearsal =
    folder === undefined ? undefined : { folder, plant: process.env.WEBFORGE_CHECK_PLANT === "1" };
  const madeUp = rehearsal === undefined ? undefined : madeUpSignIn();
  const stopping = new AbortController();
  let code = "";
  let recorded: string | undefined;
  let waiting: View | undefined;

  const forgetCode = async () => {
    if (code !== "" && (await clipboard.readText()) === code) clipboard.clear();
  };
  const run = join(data, "run");
  /** Ends the program once the code is off the clipboard and the runtime's folder is gone. */
  const leave = async () => {
    await forgetCode().catch(() => undefined);
    // Windows holds the folder until the Copilot program has ended, which takes it a moment.
    for (let tries = 0; tries < 40; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        rmSync(run, { recursive: true, force: true });
        break;
      } catch {
        // Still held: again in a moment, and at the next start.
      }
    }
    app.exit(0);
  };
  // Left to itself, Electron quits with the last window, before `leave` has cleaned up.
  app.on("window-all-closed", () => undefined);
  rmSync(run, { recursive: true, force: true, maxRetries: 5 });
  const { window, show } = await openWindow((id) => {
    if (id === "copy" && code !== "") {
      clipboard.writeText(code);
      if (waiting !== undefined) show({ ...waiting, text: ["Copied.", ...waiting.text] });
    }
    if (id === "github") {
      if (madeUp === undefined) void shell.openExternal(GITHUB);
      else madeUp.approve();
    }
    if (id === "save" && recorded !== undefined) {
      writeFileSync(join(place, "record.json"), recorded);
      show({ title: "Saved", text: ["You can close this window now."] });
    }
    if (id === "dont-save") {
      recorded = undefined;
      show({ title: "Not saved", text: ["Nothing was kept. You can close this window now."] });
    }
  });
  window.on("closed", () => {
    stopping.abort();
    void leave();
  });

  const clientId = rehearsal === undefined ? clientIdIn(place) : "made-up-client";
  if (clientId === undefined) {
    show({
      title: "Not ready yet",
      text: ["Webforge's Client ID hasn't been put in this program yet. Nothing was sent."],
    });
    return;
  }
  show({ title: "Getting a code from GitHub", text: ["One moment."] });
  const outcome = await runCheck({
    clientId,
    fetchFn: madeUp?.fetchFn ?? ((url, init) => net.fetch(String(url), init)),
    runtimePath: join(process.resourcesPath, "copilot/prebuilds/win32-x64/copilot-runtime.exe"),
    data,
    signal: stopping.signal,
    rehearsal,
    showCode: (shown) => {
      code = shown;
      waiting = {
        title: "Type this code at GitHub",
        text: [
          "Click Copy, then Open GitHub. Check that the page names Webforge, paste the code and approve.",
          "Then come back here. Please don't show this code to anyone.",
        ],
        code,
        buttons: [
          { id: "copy", label: "Copy" },
          { id: "github", label: "Open GitHub" },
        ],
      };
      show(waiting);
    },
    step: (text) => {
      void forgetCode();
      waiting = undefined;
      show({
        title: "Checking",
        text: [
          text,
          "This takes about two minutes. Closing this window stops it and saves nothing.",
        ],
      });
    },
  }).catch(() => ({ status: "failed" }) as const);

  if (outcome.status === "recorded") {
    recorded = `${JSON.stringify(outcome.record, null, 1)}\n`;
    show({
      title: "This is everything it recorded",
      text: [
        "It should hold no message, code, token or account name. An address can show what kind of Copilot plan you have. Save it if you're happy with it.",
      ],
      record: `${inWords(outcome.record).join("\n")}\n\nThe whole record:\n${recorded}`,
      buttons: [
        { id: "save", label: "Save" },
        { id: "dont-save", label: "Don't Save" },
      ],
    });
  } else if (outcome.status !== "stopped") {
    const why =
      outcome.status === "not-signed-in" ? `${outcome.status}: ${outcome.why}` : outcome.status;
    show({ title: "It didn't finish", text: [`Nothing was saved. The reason: ${why}.`] });
  }
}
