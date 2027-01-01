import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { McpApi, McpInstallResult, McpStatus } from "../../shared/ipc/mcp.js";
import { setFailureLog } from "../log.js";
import { siteSession } from "../storage/index.js";
import { failureContexts } from "../testing/log-watch.test-helper.js";
import {
  ADDED_ADDRESS,
  ADDED_ID,
  ADDRESS,
  CLAUDE,
  fakeMcp,
  statusOf,
} from "./fake-mcp.test-helper.js";
import { cannotListen, createPairingState, STATUS_EVERY_MS } from "./pairing-state.js";

afterEach(() => {
  vi.useRealTimers();
  setFailureLog(undefined);
});

/** Lets every call that has answered be taken in, moving no timer on. */
const settle = () => vi.advanceTimersByTimeAsync(0);

/** The pairing state over a fake main; timers faked. */
function setUp(start: Partial<McpStatus> = {}) {
  vi.useFakeTimers();
  const fake = fakeMcp(start);
  const copyText = vi.fn(async (_text: string): Promise<unknown> => null);
  const notify = vi.fn();
  const changed = vi.fn();
  const pairing = createPairingState({ mcp: fake.mcp, copyText, notify, changed });
  const now = () => pairing.state.getState();
  return { ...fake, pairing, now, copyText, notify, changed };
}

/** `pairing` opened, its first status taken in. */
async function opened(start: Partial<McpStatus> = {}) {
  const set = setUp(start);
  set.pairing.open();
  await settle();
  return set;
}

describe("the pairing state's status (#2010)", () => {
  it("is loading until main answers, then holds what it said", async () => {
    const { pairing, now } = setUp();
    expect(now().status).toEqual({ status: "loading" });
    pairing.open();
    expect(now().status).toEqual({ status: "loading" });
    await settle();
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
  });

  it("is read at once as it opens, then every STATUS_EVERY_MS while open, and not once closed", async () => {
    const { pairing, mcp, connect, now } = await opened();
    expect(mcp.status).toHaveBeenCalledOnce();

    connect(CLAUDE.id);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS - 1);
    expect(mcp.status).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(mcp.status).toHaveBeenCalledTimes(2);
    expect(now().status).toMatchObject({ value: { apps: [{ connected: true }] } });

    pairing.close();
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 3);
    expect(mcp.status).toHaveBeenCalledTimes(2);
  });

  it("takes nothing from a read the dialog closed on, and keeps the last status for opening again", async () => {
    const { pairing, mcp, now } = await opened();
    const late = Promise.withResolvers<McpStatus>();
    mcp.status.mockReturnValueOnce(late.promise);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    pairing.close();
    late.resolve(statusOf({ apps: [] }));
    await settle();
    expect(now().status).toEqual({ status: "ready", value: statusOf() });

    // Opened again: drawn from the last status at once, while it's read afresh.
    mcp.status.mockResolvedValue(statusOf({ apps: [] }));
    pairing.open();
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
    await settle();
    expect(now().status).toEqual({ status: "ready", value: statusOf({ apps: [] }) });
  });

  it("says a read failed, failed with none yet, and keeps the last status once it has one", async () => {
    const { pairing, mcp, notify, now } = setUp();
    mcp.status.mockRejectedValueOnce(new Error("main went away"));
    pairing.open();
    await settle();
    // Said by the dialog, in the apps' place (#3162).
    expect(now().status).toEqual({ status: "failed" });
    expect(notify).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
    mcp.status.mockRejectedValueOnce(new Error("main went away"));
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
    expect(notify).toHaveBeenCalledExactlyOnceWith(t("aiApps.failed"));
  });

  it("reads again at once when asked, loading meanwhile (#3162)", async () => {
    const { pairing, mcp, now } = setUp();
    mcp.status.mockRejectedValueOnce(new Error("main went away"));
    pairing.open();
    await settle();
    pairing.readAgain();
    expect(now().status).toEqual({ status: "loading" });
    await settle();
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
    expect(mcp.status).toHaveBeenCalledTimes(2);
  });

  it("says nothing of a failed read the dialog closed on, nor logs it", async () => {
    const { pairing, mcp, notify } = setUp();
    const { logged } = failureContexts();
    const late = Promise.withResolvers<McpStatus>();
    mcp.status.mockReturnValueOnce(late.promise);
    pairing.open();
    pairing.close();
    late.reject(new Error("main went away"));
    await settle();
    expect(notify).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it("says and logs a run of failed reads once, however many polls pass (#2502)", async () => {
    const { mcp, notify } = await opened();
    const { logged } = failureContexts();
    mcp.status.mockRejectedValue(new Error("main went away"));
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 5);
    expect(mcp.status).toHaveBeenCalledTimes(6);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(t("aiApps.failed"));
    expect(logged).toEqual(["aiApps.status"]);
  });

  it("says the next run of failures once a read has answered (#2502)", async () => {
    const { mcp, notify } = await opened();
    const { logged } = failureContexts();
    const away = new Error("main went away");
    mcp.status.mockRejectedValueOnce(away).mockRejectedValueOnce(away);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(notify).toHaveBeenCalledOnce();

    // Failing still, then answered, then failing again: said again, once.
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 2);
    mcp.status.mockRejectedValue(away);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 3);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(logged).toEqual(["aiApps.status", "aiApps.status"]);
  });

  it("says the next run of failures once a change has answered with the status (#2502)", async () => {
    const { pairing, mcp, notify } = await opened();
    mcp.status.mockRejectedValue(new Error("main went away"));
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 2);
    expect(notify).toHaveBeenCalledOnce();

    pairing.setEnabled(false);
    await settle();
    expect(notify).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 2);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("says a run of failures again in each opening (#2502)", async () => {
    const { pairing, mcp, notify } = await opened();
    mcp.status.mockRejectedValue(new Error("main went away"));
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 2);
    expect(notify).toHaveBeenCalledOnce();

    pairing.close();
    pairing.open();
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS * 2);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("says the address changed while it's open, and tells main it was seen (S27, #794)", async () => {
    const { mcp, now } = await opened({ moved: true });
    expect(now().moved).toBe(true);
    expect(mcp.seen).toHaveBeenCalledExactlyOnceWith("moved");

    // Main has forgotten it; the dialog still says it until it closes.
    mcp.status.mockResolvedValue(statusOf());
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().moved).toBe(true);
    expect(mcp.seen).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("says the list was lost while it's open, and tells main only that was seen (#3165)", async () => {
    const { pairing, mcp, now } = await opened({ lost: true });
    expect(now()).toMatchObject({ lost: true, moved: false });
    expect(mcp.seen).toHaveBeenCalledExactlyOnceWith("lost");

    mcp.status.mockResolvedValue(statusOf());
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().lost).toBe(true);
    pairing.close();
    pairing.open();
    expect(now().lost).toBe(false);
  });

  it("says AI apps may have changed as it closes after being open, once (#1615)", async () => {
    const { pairing, changed } = setUp();
    pairing.close();
    expect(changed).not.toHaveBeenCalled();
    pairing.open();
    pairing.open();
    expect(changed).not.toHaveBeenCalled();
    pairing.close();
    pairing.close();
    expect(changed).toHaveBeenCalledOnce();
  });
});

describe("the pairing state, opened again (#990)", () => {
  it("drops last time's moved note, copied address and count of statuses with no address", async () => {
    const { pairing, mcp, now } = await opened({ moved: true, address: null });
    pairing.copyLine(ADDRESS);
    await settle();
    expect(now()).toMatchObject({ moved: true, copiedLine: ADDRESS, withoutAddress: 1 });
    pairing.close();

    mcp.status.mockResolvedValue(statusOf());
    pairing.open();
    expect(now()).toMatchObject({ moved: false, copiedLine: null, withoutAddress: 0 });
  });

  it("keeps the form being filled in", async () => {
    const { pairing, now } = await opened();
    pairing.choose("other");
    pairing.rename("Cursor");
    pairing.close();
    pairing.open();
    expect(now().adding).toEqual({ kind: "other", name: "Cursor" });
  });
});

describe("whether AI apps can listen (#1624)", () => {
  it("says nothing of it while AI apps is still starting at launch, and says it if no address comes", async () => {
    const starting = statusOf({ address: null });
    const { mcp, now } = await opened(starting);
    expect(now().withoutAddress).toBe(1);

    // Started: the count starts again.
    mcp.status.mockResolvedValue(statusOf());
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().withoutAddress).toBe(0);

    // No port could be had: two statuses in a row with no address.
    mcp.status.mockResolvedValue(starting);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().withoutAddress).toBe(1);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(now().withoutAddress).toBe(2);
  });

  it("says nothing can connect only after two statuses in a row with no address", async () => {
    const starting = statusOf({ address: null });
    const { now } = await opened(starting);
    expect(cannotListen(now())).toBe(false);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(cannotListen(now())).toBe(true);
  });

  it("says nothing of it while any turning on or off is still being answered", async () => {
    const { pairing, mcp, now } = await opened({ enabled: false, address: null });
    const answers: ((status: McpStatus) => void)[] = [];
    mcp.setEnabled.mockImplementation(
      () =>
        new Promise<McpStatus>((resolve) => {
          answers.push(resolve);
        }),
    );
    pairing.setEnabled(true);
    pairing.setEnabled(false);
    pairing.setEnabled(true);
    // Two answered with no address: as many as it takes, but the third is still being answered.
    answers[0]?.(statusOf({ address: null }));
    answers[1]?.(statusOf({ address: null }));
    await settle();
    expect(now()).toMatchObject({ switching: 1, withoutAddress: 2 });
    expect(cannotListen(now())).toBe(false);

    answers[2]?.(statusOf({ address: null }));
    await settle();
    expect(cannotListen(now())).toBe(true);
  });

  it("counts no status that's off", async () => {
    const { now } = await opened({ enabled: false, address: null });
    expect(now().withoutAddress).toBe(0);
  });

  it("counts a turning on answered with no address as all of them, and one with an address as none", async () => {
    const { pairing, mcp, now } = await opened({ enabled: false, address: null });
    mcp.setEnabled.mockResolvedValueOnce(statusOf({ address: null }));
    pairing.setEnabled(true);
    await settle();
    expect(now().withoutAddress).toBe(2);
    expect(now().status).toEqual({ status: "ready", value: statusOf({ address: null }) });

    pairing.setEnabled(true);
    await settle();
    expect(now().withoutAddress).toBe(0);
    expect(mcp.setEnabled).toHaveBeenLastCalledWith(true);
  });

  it("counts each turning on or off main hasn't answered yet", async () => {
    const { pairing, mcp, now } = await opened({ enabled: false, address: null });
    const answers: ((status: McpStatus) => void)[] = [];
    mcp.setEnabled.mockImplementation(
      () =>
        new Promise<McpStatus>((resolve) => {
          answers.push(resolve);
        }),
    );
    pairing.setEnabled(true);
    pairing.setEnabled(false);
    pairing.setEnabled(true);
    expect(now().switching).toBe(3);

    answers[0]?.(statusOf());
    answers[1]?.(statusOf({ enabled: false, address: null }));
    await settle();
    expect(now().switching).toBe(1);
    answers[2]?.(statusOf());
    await settle();
    expect(now().switching).toBe(0);
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
  });

  it("counts a turning on that failed as answered, and says it failed", async () => {
    const { pairing, mcp, notify, now } = await opened({ enabled: false, address: null });
    mcp.setEnabled.mockRejectedValueOnce(new Error("main went away"));
    pairing.setEnabled(true);
    await settle();
    expect(now().switching).toBe(0);
    expect(notify).toHaveBeenCalledWith(t("aiApps.failed"));
    expect(now().status).toEqual({
      status: "ready",
      value: statusOf({ enabled: false, address: null }),
    });
  });
});

describe("adding an app", () => {
  it("offers each kind's name, keeping one the person typed when they choose another", async () => {
    const { pairing, now } = await opened();
    pairing.choose("claude");
    expect(now().adding).toEqual({ kind: "claude", name: "Claude Desktop" });
    pairing.choose("vscode");
    expect(now().adding).toEqual({ kind: "vscode", name: "VS Code" });
    pairing.choose("other");
    expect(now().adding).toEqual({ kind: "other", name: "" });
    pairing.rename("My editor");
    pairing.choose("claudeCode");
    expect(now().adding).toEqual({ kind: "claudeCode", name: "My editor" });
  });

  it("pairs it, shows its setup at its own address with no key, and reads the status again (AIA-19)", async () => {
    const { pairing, mcp, now } = await opened();
    pairing.choose("other");
    pairing.rename("Cursor");
    pairing.add();
    await settle();

    expect(mcp.add).toHaveBeenCalledWith("Cursor", "other");
    expect(now()).toMatchObject({ adding: null, addError: undefined });
    // Just these: no key, and no time it was paired at, as nothing lapses.
    expect(now().shown).toStrictEqual({
      id: ADDED_ID,
      kind: "other",
      name: "Cursor",
      address: ADDED_ADDRESS,
    });
    expect(now()).not.toHaveProperty("now");
    expect(mcp.status).toHaveBeenCalledTimes(2);
    expect(now().status).toMatchObject({ value: { apps: [CLAUDE, { id: ADDED_ID }] } });
  });

  it("says why an app wasn't added, keeping its form, until its name or kind changes", async () => {
    const { pairing, mcp, now } = await opened();
    pairing.choose("claude");
    for (const status of ["name-empty", "name-taken", "off", "failed"] as const) {
      mcp.add.mockResolvedValueOnce({ status });
      pairing.add();
      await settle();
      expect(now().addError).toBe(t(`aiApps.add.failed.${status}`));
      expect(now().adding).toEqual({ kind: "claude", name: "Claude Desktop" });
      expect(now().shown).toBeNull();
    }
    pairing.rename("Claude");
    expect(now().addError).toBeUndefined();

    mcp.add.mockResolvedValueOnce({ status: "name-taken" });
    pairing.add();
    await settle();
    pairing.choose("other");
    expect(now().addError).toBeUndefined();
  });

  it("says it failed when main couldn't be asked, keeping the form", async () => {
    const { pairing, mcp, notify, now } = await opened();
    pairing.choose("claude");
    mcp.add.mockRejectedValueOnce(new Error("main went away"));
    pairing.add();
    await settle();
    expect(notify).toHaveBeenCalledWith(t("aiApps.failed"));
    expect(now().adding).not.toBeNull();
    expect(now().shown).toBeNull();
  });

  it("adds the app once while it's being added, Enter held down or Add pressed again (#1744)", async () => {
    const { pairing, mcp, now } = await opened();
    const added = mcp.add.getMockImplementation();
    let pair: () => void = () => undefined;
    mcp.add.mockImplementationOnce(
      (name, kind) =>
        new Promise((resolve) => {
          pair = () => resolve(added?.(name, kind) ?? Promise.reject(new Error("no mock")));
        }),
    );
    pairing.choose("claude");
    pairing.add();
    pairing.add();
    pairing.add();
    pair();
    await settle();
    expect(mcp.add).toHaveBeenCalledOnce();
    expect(now().shown?.id).toBe(ADDED_ID);

    // Once it has answered, another can be added.
    pairing.choose("other");
    pairing.rename("Cursor");
    pairing.add();
    await settle();
    expect(mcp.add).toHaveBeenCalledTimes(2);
  });

  it("lets another add go once one fails", async () => {
    const { pairing, mcp } = await opened();
    pairing.choose("claude");
    mcp.add.mockRejectedValueOnce(new Error("main went away"));
    pairing.add();
    await settle();
    pairing.add();
    await settle();
    expect(mcp.add).toHaveBeenCalledTimes(2);
  });

  it("adds nothing with no form, and Cancel drops the form", async () => {
    const { pairing, mcp, now } = await opened();
    pairing.add();
    await settle();
    expect(mcp.add).not.toHaveBeenCalled();
    pairing.choose("claude");
    pairing.cancelAdd();
    expect(now().adding).toBeNull();
  });
});

describe("a new app, while it waits to connect (AIA-19)", () => {
  /** Opened, with Claude Code just paired, not yet connected. */
  async function paired() {
    const set = await opened({ apps: [] });
    set.pairing.choose("claudeCode");
    set.pairing.add();
    await settle();
    return set;
  }

  it("runs no countdown: the polling is its only timer", async () => {
    await paired();
    expect(vi.getTimerCount()).toBe(1);
  });

  it("shows its setup for as long as it takes: past 6 minutes, nothing has lapsed", async () => {
    const { mcp, now } = await paired();
    const shown = now().shown;
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(now().shown).toBe(shown);
    expect(now().status).toMatchObject({
      value: { apps: [{ id: ADDED_ID, claimed: false, connected: false }] },
    });
    expect(mcp.remove).not.toHaveBeenCalled();
  });

  it("keeps its setup while the dialog is closed and opened again, until Done", async () => {
    const { pairing, now } = await paired();
    pairing.close();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    pairing.open();
    await settle();
    expect(now().shown?.id).toBe(ADDED_ID);
    pairing.done();
    expect(now().shown).toBeNull();
  });
});

describe("copying", () => {
  it("copies the address and each command as text, and says which was copied", async () => {
    const { pairing, copyText, now } = await opened();
    pairing.copy("address", ADDED_ADDRESS);
    await settle();
    expect(copyText).toHaveBeenLastCalledWith(ADDED_ADDRESS);
    expect(now().copied).toBe("address");

    const command = `claude mcp add --transport http --scope user webforge ${ADDED_ADDRESS}`;
    pairing.copy("step1", command);
    await settle();
    expect(copyText).toHaveBeenLastCalledWith(command);
    expect(copyText).toHaveBeenCalledTimes(2);
    expect(now().copied).toBe("step1");
  });

  it("keeps the address under the switch apart from the pairing's copies (#1624)", async () => {
    const { pairing, copyText, now } = await opened();
    pairing.copy("address", ADDED_ADDRESS);
    await settle();
    pairing.copyLine(ADDRESS);
    await settle();
    expect(copyText).toHaveBeenLastCalledWith(ADDRESS);
    expect(now()).toMatchObject({ copied: "address", copiedLine: ADDRESS });
  });

  it("says a copy failed, and marks nothing copied", async () => {
    const { pairing, copyText, notify, now } = await opened();
    copyText.mockRejectedValueOnce(new Error("no clipboard"));
    copyText.mockRejectedValueOnce(new Error("no clipboard"));
    pairing.copy("address", ADDED_ADDRESS);
    pairing.copyLine(ADDRESS);
    await settle();
    const words = t("site.clipboard.copyFailed");
    expect(notify.mock.calls).toEqual([[words], [words]]);
    expect(now()).toMatchObject({ copied: null, copiedLine: null });
  });

  it("keeps what was copied until Done, which takes the setup, the copy and the install with it", async () => {
    const { pairing, now } = await opened();
    pairing.choose("vscode");
    pairing.add();
    await settle();
    pairing.copy("address", ADDED_ADDRESS);
    pairing.install(ADDED_ID);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(now()).toMatchObject({ copied: "address", installed: "opened" });

    pairing.done();
    expect(now()).toMatchObject({ shown: null, copied: null, installed: null });
  });
});

describe("installing a paired app (#980)", () => {
  it("says what installing came to, and that it failed when main couldn't be asked", async () => {
    const { pairing, mcp, now } = await opened();
    mcp.install.mockResolvedValueOnce({ status: "shown" });
    pairing.install(ADDED_ID);
    await settle();
    expect(mcp.install).toHaveBeenCalledWith(ADDED_ID);
    expect(now().installed).toBe("shown");

    mcp.install.mockRejectedValueOnce(new Error("main went away"));
    pairing.install(ADDED_ID);
    await settle();
    expect(now().installed).toBe("failed");
  });

  it("installs once while it's being installed, and says nothing of it after Done (#3162)", async () => {
    const { pairing, mcp, now } = await opened();
    const answer = Promise.withResolvers<McpInstallResult>();
    mcp.install.mockReturnValueOnce(answer.promise);
    pairing.install(ADDED_ID);
    pairing.install(ADDED_ID);
    expect(mcp.install).toHaveBeenCalledOnce();
    expect(now().installing).toBe(ADDED_ID);

    pairing.done();
    answer.resolve({ status: "failed" });
    await settle();
    expect(now()).toMatchObject({ installed: null, installing: null });
  });

  it("can add and install again once opened after going meanwhile (#3162)", async () => {
    const { pairing, mcp, now } = await opened();
    mcp.add.mockReturnValueOnce(new Promise(() => undefined));
    mcp.install.mockReturnValueOnce(new Promise(() => undefined));
    pairing.choose("claude");
    pairing.add();
    pairing.install(ADDED_ID);
    pairing.dispose();
    expect(now()).toMatchObject({ pairing: false, installing: null });
  });
});

describe("removing an app, and letting one work without asking", () => {
  it("asks first, and removes it once answered, cutting it off", async () => {
    const { pairing, mcp, now } = await opened();
    pairing.askRemove(CLAUDE);
    expect(now().removing).toEqual(CLAUDE);
    pairing.remove();
    expect(now().removing).toBeNull();
    await settle();
    expect(mcp.remove).toHaveBeenCalledWith(CLAUDE.id);
    expect(now().status).toEqual({ status: "ready", value: statusOf({ apps: [] }) });
  });

  it("removes nothing when the question was cancelled", async () => {
    const { pairing, mcp, now } = await opened();
    pairing.askRemove(CLAUDE);
    pairing.cancelRemove();
    expect(now().removing).toBeNull();
    pairing.remove();
    await settle();
    expect(mcp.remove).not.toHaveBeenCalled();
  });

  it("says a removal failed, keeping the status", async () => {
    const { pairing, mcp, notify, now } = await opened();
    mcp.remove.mockRejectedValueOnce(new Error("main went away"));
    pairing.askRemove(CLAUDE);
    pairing.remove();
    await settle();
    expect(notify).toHaveBeenCalledWith(t("aiApps.failed"));
    expect(now().status).toEqual({ status: "ready", value: statusOf() });
  });

  it("lets an app work without asking, for this window's opening, taking the status main answers with (UA-9, R6)", async () => {
    const { pairing, mcp, now } = await opened();
    pairing.setUnasked(CLAUDE, true);
    await settle();
    expect(mcp.setUnasked).toHaveBeenCalledWith(siteSession(), CLAUDE.id, true);
    expect(now().status).toMatchObject({ value: { apps: [{ unasked: true }] } });
  });

  it("says a tick that wasn't saved, naming the app, keeping the status (UA-9)", async () => {
    const { pairing, mcp, notify, now } = await opened();
    mcp.setUnasked.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    pairing.setUnasked(CLAUDE, true);
    await settle();
    expect(notify).toHaveBeenCalledWith(t("aiApps.unasked.failed", { name: "Claude" }));
    expect(now().status).toEqual({ status: "ready", value: statusOf() });

    mcp.setUnasked.mockRejectedValueOnce(new Error("main went away"));
    pairing.setUnasked(CLAUDE, true);
    await settle();
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenLastCalledWith(t("aiApps.unasked.failed", { name: "Claude" }));
  });
});

describe("disposing of the pairing state", () => {
  it("stops every timer: the polling fires no more", async () => {
    const { pairing, mcp, now } = await opened({ apps: [] });
    pairing.choose("claudeCode");
    pairing.add();
    await settle();
    expect(vi.getTimerCount()).toBe(1);

    pairing.dispose();
    expect(vi.getTimerCount()).toBe(0);
    const reads = mcp.status.mock.calls.length;
    const before = now();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mcp.status).toHaveBeenCalledTimes(reads);
    expect(now()).toBe(before);
  });

  it("leaves no timer when it goes with a new app waiting and a turning on under way (#2010)", async () => {
    const { pairing, mcp, now } = await opened({ apps: [] });
    pairing.choose("claudeCode");
    pairing.add();
    await settle();
    mcp.setEnabled.mockReturnValueOnce(Promise.withResolvers<McpStatus>().promise);
    pairing.setEnabled(true);
    expect(now().switching).toBe(1);

    pairing.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets nothing under way set anything after it", async () => {
    const { pairing, mcp, copyText, now } = await opened({
      enabled: false,
      address: null,
    });
    const read = Promise.withResolvers<McpStatus>();
    const turning = Promise.withResolvers<McpStatus>();
    const pairs = Promise.withResolvers<Awaited<ReturnType<typeof mcp.add>>>();
    const copying = Promise.withResolvers<unknown>();
    const copyingLine = Promise.withResolvers<unknown>();
    const installing = Promise.withResolvers<McpInstallResult>();
    const removing = Promise.withResolvers<McpStatus>();
    const unasking = Promise.withResolvers<Awaited<ReturnType<McpApi["setUnasked"]>>>();
    mcp.status.mockReturnValueOnce(read.promise);
    mcp.setEnabled.mockReturnValueOnce(turning.promise);
    mcp.add.mockReturnValueOnce(pairs.promise);
    copyText.mockReturnValueOnce(copying.promise);
    copyText.mockReturnValueOnce(copyingLine.promise);
    mcp.install.mockReturnValueOnce(installing.promise);
    mcp.remove.mockReturnValueOnce(removing.promise);
    mcp.setUnasked.mockReturnValueOnce(unasking.promise);

    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    pairing.setEnabled(true);
    pairing.choose("claude");
    pairing.add();
    pairing.copy("address", ADDED_ADDRESS);
    pairing.copyLine(ADDRESS);
    pairing.install(ADDED_ID);
    pairing.askRemove(CLAUDE);
    pairing.remove();
    pairing.setUnasked(CLAUDE, true);
    const reads = mcp.status.mock.calls.length;

    pairing.dispose();
    // Taken after: dispose itself counts the turning on under way as answered.
    const before = now();
    expect(before.switching).toBe(0);
    read.resolve(statusOf({ moved: true }));
    turning.resolve(statusOf({ address: null }));
    pairs.resolve({
      status: "paired",
      app: { ...CLAUDE, id: ADDED_ID },
      address: ADDRESS,
    });
    copying.resolve(null);
    copyingLine.resolve(null);
    installing.resolve({ status: "opened" });
    removing.resolve(statusOf({ apps: [] }));
    unasking.resolve(statusOf());
    await vi.advanceTimersByTimeAsync(60_000);

    expect(now()).toBe(before);
    // Nor does the add that answered go on to read the status.
    expect(mcp.status).toHaveBeenCalledTimes(reads);
    expect(mcp.seen).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says AI apps may have changed when it goes while open", async () => {
    const { pairing, changed } = await opened();
    pairing.dispose();
    expect(changed).toHaveBeenCalledOnce();
    // The dialog's own close, after: said once.
    pairing.close();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("waits on no turning on or off from before it, once opened again (Fast Refresh)", async () => {
    const { pairing, mcp, now } = await opened({ enabled: false, address: null });
    const turning = Promise.withResolvers<McpStatus>();
    mcp.setEnabled.mockReturnValueOnce(turning.promise);
    pairing.setEnabled(true);
    expect(now().switching).toBe(1);

    pairing.dispose();
    pairing.open();
    turning.resolve(statusOf());
    await settle();
    expect(now().switching).toBe(0);
  });

  it("works again when opened after, as React's Strict Mode does", async () => {
    const { pairing, mcp, now } = await opened({ apps: [] });
    pairing.close();
    pairing.dispose();

    pairing.open();
    await settle();
    expect(mcp.status).toHaveBeenCalledTimes(2);
    pairing.choose("claudeCode");
    pairing.add();
    await settle();
    expect(now().shown?.id).toBe(ADDED_ID);
    await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    expect(mcp.status).toHaveBeenCalledTimes(4);
    // The polling runs again: its one timer.
    expect(vi.getTimerCount()).toBe(1);
  });
});
