import type { Session } from "electron";
import { describe, expect, it, vi } from "vitest";
import { appChannels } from "../shared/ipc/app.js";
import { helpChannels } from "../shared/ipc/help.js";
import { type AppCallsDeps, appCallsFeature } from "./app-calls.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import type { HelpWindows } from "./help-window.js";

/** The app's calls, registered on `platform`, with what they reached. */
function setUp(platform: NodeJS.Platform) {
  const fake = fakeIpc();
  const menu = { setApplicationMenu: vi.fn(), buildFromTemplate: vi.fn(() => ({})) };
  const spellCheck = {
    availableSpellCheckerLanguages: [],
    setSpellCheckerLanguages: vi.fn(),
    setSpellCheckerDictionaryDownloadURL: vi.fn(),
  };
  const session = vi.fn(() => spellCheck as unknown as Session);
  const deps: AppCallsDeps = {
    app: {
      getVersion: () => "1.2.3",
      isPackaged: false,
      getAppPath: () => "/no/such/app",
      getPreferredSystemLanguages: () => ["en-GB"],
    },
    menu: menu as unknown as AppCallsDeps["menu"],
    focusedWindow: () => null,
    session,
    shell: () => ({ openExternal: vi.fn(), openPath: vi.fn() }),
    platform,
    development: false,
    helpWindows: {} as HelpWindows,
    mainWindow: () => undefined,
    crashReports: { registerHandlers: vi.fn() },
    reportDialogs: { chooseScreenshotToSave: async () => undefined },
  };
  const feature = appCallsFeature(deps);
  return { feature, fake, menu, spellCheck, session, deps };
}

describe("appCallsFeature (#985)", () => {
  it("looks the default session up only once Electron is ready, without dictionary downloads", () => {
    const { feature, fake, session, spellCheck, deps } = setUp("win32");
    expect(session).not.toHaveBeenCalled();

    feature.register?.(fake.ipc, trustedSender);

    expect(spellCheck.setSpellCheckerDictionaryDownloadURL).toHaveBeenCalledOnce();
    expect(deps.crashReports.registerHandlers).toHaveBeenCalledOnce();
  });

  it("registers Help's, the guides', the licences', spell check's and its own calls", () => {
    const { feature, fake } = setUp("win32");
    feature.register?.(fake.ipc, trustedSender);

    expect(fake.channels()).toEqual(
      expect.arrayContaining([
        appChannels.getInfo.channel,
        appChannels.setNativeMenus.channel,
        appChannels.setSpellCheckLanguage.channel,
        appChannels.openGuide.channel,
        appChannels.listLicences.channel,
        helpChannels.open.channel,
      ]),
    );
  });

  it("answers its version", async () => {
    const { feature, fake } = setUp("win32");
    feature.register?.(fake.ipc, trustedSender);

    expect(await fake.invoke(appChannels.getInfo)).toMatchObject({ version: "1.2.3" });
  });

  it("leaves the menu bar alone off macOS, and sets it on macOS (LF-13)", async () => {
    const windows = setUp("win32");
    windows.feature.register?.(windows.fake.ipc, trustedSender);
    expect(await windows.fake.invoke(appChannels.setNativeMenus, [])).toBeNull();
    expect(windows.menu.setApplicationMenu).not.toHaveBeenCalled();

    const mac = setUp("darwin");
    mac.feature.register?.(mac.fake.ipc, trustedSender);
    expect(await mac.fake.invoke(appChannels.setNativeMenus, [])).toBeNull();
    expect(mac.menu.setApplicationMenu).toHaveBeenCalledOnce();
  });
});
