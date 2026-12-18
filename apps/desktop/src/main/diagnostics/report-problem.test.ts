import { t } from "@webforge/i18n";
import type { NativeImage } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appChannels } from "../../shared/ipc/app.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { reportFeature } from "./report-ipc.js";
import {
  createReportCalls,
  ISSUE_FORM,
  type ReportParts,
  reportAddress,
  systemName,
} from "./report-problem.js";

const PARTS = { version: "0.3.0", system: "Windows 10.0.26300 (x64)" } as const;

/** A stand-in for Electron's screenshot of the window. */
function image(width = 1600): NativeImage {
  const small = {
    toJPEG: () => Buffer.from("jpeg"),
    getSize: () => ({ width: 640, height: 360 }),
  };
  return {
    isEmpty: () => false,
    getSize: () => ({ width, height: 900 }),
    resize: vi.fn(() => small),
    toJPEG: () => Buffer.from("jpeg"),
    toPNG: () => Buffer.from("png"),
  } as unknown as NativeImage;
}

function setUp(changes: Partial<ReportParts> = {}) {
  const fake = fakeIpc();
  const parts: ReportParts = {
    ...PARTS,
    openExternal: vi.fn(async () => undefined),
    capture: async () => image(),
    chooseFile: async () => "C:/Users/rosa/Desktop/screenshot.png",
    writeFile: vi.fn(async () => undefined),
    ...changes,
  };
  // As main registers them: the calls created when first used (#892).
  const calls = createReportCalls(parts);
  reportFeature({ calls: async () => calls }).register?.(fake.ipc, trustedSender);
  return { parts, invoke: fake.invoke };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Report a Problem (5.23, OL-10)", () => {
  it("names the system as a report gives it", () => {
    expect(systemName("win32", "10.0.26300", "x64")).toBe("Windows 10.0.26300 (x64)");
    expect(systemName("darwin", "25.1.0", "arm64")).toBe("macOS 25.1.0 (arm64)");
    expect(systemName("linux", "6.8.0", "x64")).toBe("Linux 6.8.0 (x64)");
  });

  it("opens the beta form with the message, the version and the system, and nothing else", () => {
    const report = reportAddress("issue", "The menu won't open", PARTS);
    expect(report?.cut).toBe(false);
    expect(report?.address.startsWith(`${ISSUE_FORM}?`)).toBe(true);
    const query = new URL(report?.address ?? "").searchParams;
    expect(query.get("template")).toBe("beta-bug.yml");
    expect(query.get("version")).toBe("0.3.0, Windows 10.0.26300 (x64)");
    expect(query.get("happened")).toBe(
      `The menu won't open\n\n${t("help.report.details", { version: "0.3.0", system: PARTS.system })}`,
    );
    expect([...query.keys()]).toEqual(["template", "version", "happened"]);
  });

  it("shortens a long message to fit the browser's address, and says so", () => {
    // "&" and ";" take three characters each in an address.
    const long = "Broke & froze; ".repeat(400);
    const report = reportAddress("issue", long, PARTS);
    expect(report?.cut).toBe(true);
    const address = report?.address ?? "";
    expect(address.length).toBeLessThanOrEqual(7000);
    const happened = new URL(address).searchParams.get("happened") ?? "";
    expect(happened.startsWith("Broke & froze;")).toBe(true);
    expect(happened).toContain(t("help.report.cut"));
    // One that fits is left whole.
    expect(reportAddress("issue", "Short", PARTS)?.address).not.toContain(
      encodeURIComponent("Cut short"),
    );
  });

  it("emails the report only once there's an address to send it to", () => {
    expect(reportAddress("mail", "Hello", PARTS)).toBeUndefined();
    const mail = reportAddress("mail", "Hello & more", { ...PARTS, email: "beta@example.com" });
    expect(mail?.address.startsWith("mailto:beta@example.com?subject=")).toBe(true);
    expect(decodeURIComponent(mail?.address.split("&body=")[1] ?? "")).toContain("Hello & more");
  });

  it("hands the address to the browser and makes no request itself", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { parts, invoke } = setUp();

    expect(await invoke(appChannels.openReport, "issue", "It froze")).toBe("opened");
    expect(parts.openExternal).toHaveBeenCalledOnce();
    expect(await invoke(appChannels.openReport, "mail", "It froze")).toBe("unavailable");
    expect(fetch).not.toHaveBeenCalled();
    expect(await invoke(appChannels.getReportInfo)).toEqual({ ...PARTS, mail: false });

    // Shortened to fit: opened, and the person told to paste the rest.
    expect(await invoke(appChannels.openReport, "issue", "Broke & froze; ".repeat(400))).toBe(
      "cut",
    );

    const failing = setUp({ openExternal: async () => Promise.reject(new Error("no browser")) });
    expect(await failing.invoke(appChannels.openReport, "issue", "It froze")).toBe("failed");
  });

  it("takes the window's screenshot when asked, shows it small, and saves it as PNG", async () => {
    const { parts, invoke } = setUp();
    expect(await invoke(appChannels.saveWindowCapture)).toBe("none");

    const taken = await invoke(appChannels.captureWindow);
    expect(taken.status).toBe("captured");
    if (taken.status !== "captured") throw new Error(`Not captured: ${taken.status}`);
    expect(taken.preview.startsWith("data:image/jpeg;base64,")).toBe(true);

    expect(await invoke(appChannels.saveWindowCapture)).toBe("saved");
    expect(parts.writeFile).toHaveBeenCalledWith(
      "C:/Users/rosa/Desktop/screenshot.png",
      Buffer.from("png"),
    );
    // Forgotten when the dialog closes: nothing more to save.
    await invoke(appChannels.discardWindowCapture);
    expect(await invoke(appChannels.saveWindowCapture)).toBe("none");
  });

  it("says when there's no window to take, or the person cancels saving", async () => {
    const none = setUp({ capture: async () => undefined });
    expect(await none.invoke(appChannels.captureWindow)).toEqual({ status: "failed" });

    const cancelled = setUp({ chooseFile: async () => undefined });
    await cancelled.invoke(appChannels.captureWindow);
    expect(await cancelled.invoke(appChannels.saveWindowCapture)).toBe("cancelled");
    expect(cancelled.parts.writeFile).not.toHaveBeenCalled();
  });
});
