import { EventEmitter } from "node:events";
import type { App, BrowserWindow, ContextMenuParams, MenuItemConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { appChannels } from "../shared/ipc/app.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import {
  contextMenuTemplate,
  installContextMenu,
  setSpellCheckLanguage,
  spellCheckAvailable,
  spellCheckFeature,
  spellCheckLanguageFor,
  stopDictionaryDownloads,
} from "./spellcheck.js";

const EDIT_FLAGS = {
  canUndo: false,
  canRedo: false,
  canCut: true,
  canCopy: true,
  canPaste: true,
  canDelete: true,
  canSelectAll: true,
  canEditRichly: false,
};

const params = (extra: Partial<ContextMenuParams> = {}) => ({
  misspelledWord: "",
  dictionarySuggestions: [],
  isEditable: true,
  selectionText: "",
  editFlags: EDIT_FLAGS,
  ...extra,
});

/** The menu as labels, separators as "—", disabled items in brackets. */
const labels = (items: MenuItemConstructorOptions[]) =>
  items.map((item) =>
    item.type === "separator" ? "—" : item.enabled === false ? `[${item.label}]` : item.label,
  );

describe("contextMenuTemplate (F-ED-19)", () => {
  it("offers suggestions and Add to Dictionary for a misspelt word, then editing", () => {
    const actions = { replaceMisspelling: vi.fn(), addToDictionary: vi.fn() };

    const items = contextMenuTemplate(
      params({
        misspelledWord: "bakeyr",
        dictionarySuggestions: ["bakery", "baker", "bakers", "bake", "bakes", "baked"],
      }),
      actions,
    );

    expect(labels(items)).toEqual([
      "bakery",
      "baker",
      "bakers",
      "bake",
      "bakes",
      "—",
      "Add to Dictionary",
      "—",
      "Cut",
      "Copy",
      "Paste",
      "—",
      "Select All",
    ]);
    items[0]?.click?.(undefined as never, undefined, undefined as never);
    items[6]?.click?.(undefined as never, undefined, undefined as never);
    expect(actions.replaceMisspelling).toHaveBeenCalledWith("bakery");
    expect(actions.addToDictionary).toHaveBeenCalledWith("bakeyr");
  });

  it("says when there are no suggestions, and disables what can't be done", () => {
    const items = contextMenuTemplate(
      params({
        misspelledWord: "zzxq",
        editFlags: { ...EDIT_FLAGS, canCut: false, canPaste: false },
      }),
      { replaceMisspelling: vi.fn(), addToDictionary: vi.fn() },
    );

    expect(labels(items).slice(0, 6)).toEqual([
      "[No Suggestions]",
      "—",
      "Add to Dictionary",
      "—",
      "[Cut]",
      "Copy",
    ]);
  });

  it("offers Copy on selected text that can't be edited, and nothing elsewhere", () => {
    const actions = { replaceMisspelling: vi.fn(), addToDictionary: vi.fn() };

    expect(
      labels(contextMenuTemplate(params({ isEditable: false, selectionText: "Hours" }), actions)),
    ).toEqual(["Copy"]);
    expect(contextMenuTemplate(params({ isEditable: false, selectionText: " " }), actions)).toEqual(
      [],
    );
  });
});

describe("spell check languages", () => {
  const windows = ["en-GB", "en-US", "fr-FR", "de-DE"];

  it("runs only with the system's own checker: Windows and macOS", () => {
    expect(spellCheckAvailable("win32")).toBe(true);
    expect(spellCheckAvailable("darwin")).toBe(true);
    expect(spellCheckAvailable("linux")).toBe(false);
  });

  it("picks a regional language: the site's, else the system's, else the first one", () => {
    const available = ["en", "en-US", "en-GB", "fr", "fr-FR", "de-DE"];

    expect(spellCheckLanguageFor("en-gb", available)).toBe("en-GB");
    // A bare language takes the system's region when the system speaks it; Windows' own
    // checkers know only regional languages.
    expect(spellCheckLanguageFor("en", available, ["de-AT", "en-GB"])).toBe("en-GB");
    expect(spellCheckLanguageFor("en", available, ["de-DE"])).toBe("en-US");
    expect(spellCheckLanguageFor("fr-CA", available)).toBe("fr-FR");
    expect(spellCheckLanguageFor("ja", available)).toBeUndefined();
  });

  it("sets the site's language on Windows only, keeping the current one when there is none", () => {
    const session = { availableSpellCheckerLanguages: windows, setSpellCheckerLanguages: vi.fn() };

    setSpellCheckLanguage(session, "de", "win32", ["de-CH"]);
    setSpellCheckLanguage(session, "ja", "win32");
    setSpellCheckLanguage(session, "fr", "darwin");

    expect(session.setSpellCheckerLanguages.mock.calls).toEqual([[["de-DE"]]]);
  });

  it("serves the renderer's request through IPC, from the app's own page only", async () => {
    const fake = fakeIpc();
    const session = {
      availableSpellCheckerLanguages: windows,
      setSpellCheckerLanguages: vi.fn(),
    };
    spellCheckFeature({ session, platform: "win32", systemLanguages: [] }).register?.(
      fake.ipc,
      trustedSender,
    );

    await expect(fake.invoke(appChannels.setSpellCheckLanguage, "fr")).resolves.toBeNull();
    await expect(
      fake.invokeFrom("https://evil.example", appChannels.setSpellCheckLanguage, "de"),
    ).rejects.toThrow(IPC_FAILED);
    // A request the contract refuses, sent as it is.
    await expect(fake.invokeRaw(appChannels.setSpellCheckLanguage, "not a tag")).rejects.toThrow(
      IPC_FAILED,
    );

    expect(session.setSpellCheckerLanguages.mock.calls).toEqual([[["fr-FR"]]]);
  });
});

describe("stopDictionaryDownloads (#2888)", () => {
  /** What each session `platform`'s app makes is told, as it's made. */
  function made(platform: NodeJS.Platform) {
    const app = new EventEmitter();
    stopDictionaryDownloads(app as unknown as App, platform);
    return ["the editor's", "a hidden view's"].map(() => {
      const session = {
        setSpellCheckerDictionaryDownloadURL: vi.fn(),
        setSpellCheckerLanguages: vi.fn(),
      };
      app.emit("session-created", session);
      return {
        address: session.setSpellCheckerDictionaryDownloadURL.mock.calls,
        languages: session.setSpellCheckerLanguages.mock.calls,
      };
    });
  }

  it("gives every session an address nothing listens on, and leaves Windows its languages", () => {
    const told = { address: [["http://127.0.0.1:9/"]], languages: [] };
    expect(made("win32")).toEqual([told, told]);
  });

  it("gives Linux, which has no spell check, no language to ask a dictionary for", () => {
    const told = { address: [["http://127.0.0.1:9/"]], languages: [[[]]] };
    expect(made("linux")).toEqual([told, told]);
  });
});

describe("installContextMenu", () => {
  it("pops the menu up on right-clicks that have something to offer", () => {
    let onContextMenu: ((event: unknown, params: ContextMenuParams) => void) | undefined;
    const contents = {
      on: vi.fn((_name: string, listener: typeof onContextMenu) => {
        onContextMenu = listener;
      }),
      replaceMisspelling: vi.fn(),
      session: { addWordToSpellCheckerDictionary: vi.fn() },
    };
    const window = { webContents: contents } as unknown as BrowserWindow;
    const popup = vi.fn();
    const buildMenu = vi.fn(() => ({ popup }));
    installContextMenu(window, buildMenu);

    onContextMenu?.({}, params({ isEditable: false }) as ContextMenuParams);
    expect(buildMenu).not.toHaveBeenCalled();

    onContextMenu?.(
      {},
      params({ misspelledWord: "teh", dictionarySuggestions: ["the"] }) as ContextMenuParams,
    );
    expect(popup).toHaveBeenCalledWith({ window });
    const [template] = buildMenu.mock.calls[0] as unknown as [MenuItemConstructorOptions[]];
    template[0]?.click?.(undefined as never, undefined, undefined as never);
    template[2]?.click?.(undefined as never, undefined, undefined as never);
    expect(contents.replaceMisspelling).toHaveBeenCalledWith("the");
    expect(contents.session.addWordToSpellCheckerDictionary).toHaveBeenCalledWith("teh");
  });
});
