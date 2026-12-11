import { afterEach, describe, expect, it, vi } from "vitest";
import { aiEvents } from "../shared/ipc/ai.js";
import { type AppApi, appChannels, appEvents } from "../shared/ipc/app.js";
import { assistantEvents } from "../shared/ipc/assistant.js";
import { helpEvents } from "../shared/ipc/help.js";
import { previewEvents } from "../shared/ipc/preview.js";
import { projectEvents } from "../shared/ipc/project.js";
import { publishEvents } from "../shared/ipc/publish.js";
import { siteEvents } from "../shared/ipc/site.js";
import { updatesEvents } from "../shared/ipc/updates.js";
import { versionsEvents } from "../shared/ipc/versions.js";
import type { IpcRequest } from "../shared/ipc-contract.js";
import { registerFailureLog } from "./failure-ipc.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { setLogSink } from "./log.js";

afterEach(() => {
  setLogSink();
  vi.restoreAllMocks();
});

/** The failure log's call, registered as the app registers it (#1981). */
function setUp(now?: () => number) {
  const fake = fakeIpc();
  registerFailureLog(fake.ipc, trustedSender, now);
  return fake;
}

/** The failure log's call from the app's page, typed by the contract. */
function invoker(now?: () => number) {
  const fake = setUp(now);
  return (...args: Parameters<AppApi["logFailure"]>) =>
    fake.invoke(appChannels.logFailure, ...args);
}

describe("registerFailureLog (R12)", () => {
  it("logs where a handled failure happened and its code", async () => {
    const lines: string[] = [];
    setLogSink((_level, line) => lines.push(line));
    const invoke = invoker();

    expect(await invoke("clipboard.paste", "Error ipc-failed")).toBeNull();

    expect(lines).toEqual([
      "The editor handled a failure (context=clipboard.paste, code=Error ipc-failed)",
    ]);
  });

  it("refuses anything but a plain context and code, so no message or path gets in", async () => {
    const lines: string[] = [];
    setLogSink((_level, line) => lines.push(line));
    const fake = setUp();

    // Requests the contract refuses, sent as they are.
    for (const [context, code] of [
      ["clipboard.paste", "EACCES: permission denied, open '/home/ana/x'"],
      ["/home/ana", "TypeError"],
      ["Clipboard paste", "TypeError"],
      ["clipboard.paste", "a b c"],
    ]) {
      await expect(fake.invokeRaw(appChannels.logFailure, context, code)).rejects.toThrow(
        IPC_FAILED,
      );
    }
    expect(lines.join("\n")).not.toMatch(/home|EACCES:/);
  });

  it("logs at most 10 failures a minute, then says how many it left out", async () => {
    const lines: string[] = [];
    setLogSink((_level, line) => lines.push(line));
    let time = 0;
    const invoke = invoker(() => time);

    for (let failure = 0; failure < 25; failure += 1) {
      await invoke("autosave.commit", "Error ipc-failed");
    }
    expect(lines).toHaveLength(10);

    time = 60_000;
    await invoke("clipboard.paste", "TypeError");
    expect(lines.slice(10)).toEqual([
      "The editor handled more failures than the log keeps (dropped=15)",
      "The editor handled a failure (context=clipboard.paste, code=TypeError)",
    ]);
  });

  it("logs the preload's dropped events by channel, every one, and within the same cap (#1986)", async () => {
    const lines: string[] = [];
    setLogSink((_level, line) => lines.push(line));
    let time = 0;
    const invoke = invoker(() => time);
    const channels = [
      aiEvents,
      appEvents,
      assistantEvents,
      helpEvents,
      previewEvents,
      projectEvents,
      publishEvents,
      siteEvents,
      updatesEvents,
      versionsEvents,
    ].flatMap((events) => Object.values(events).map(({ channel }) => channel));

    // Each event's channel, as `logDroppedEvent` sends it: one the contract refused would throw.
    for (const channel of channels) {
      time += 60_000;
      await invoke("ipc.event", `dropped ${channel}`);
    }
    expect(lines).toHaveLength(channels.length);

    // A sender gone wrong: a flood of one channel's drops keeps to the cap.
    time += 60_000;
    for (let drop = 0; drop < 50; drop += 1) {
      await invoke("ipc.event", "dropped app:flush");
    }
    expect(lines).toHaveLength(channels.length + 10);
  });
});
