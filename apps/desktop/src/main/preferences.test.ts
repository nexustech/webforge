import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "../shared/ipc/prefs.js";
import { ipcContract } from "../shared/ipc-contract.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import {
  openPreferencesStore,
  parsePreferences,
  registerPreferencesHandlers,
} from "./preferences.js";

describe("parsePreferences", () => {
  it("gives the defaults for anything that isn't an object", () => {
    expect(parsePreferences(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("dark")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it("keeps an interface zoom that is one of its levels, and 100% for any other", () => {
    expect(parsePreferences({ interfaceZoom: 1.25 }).interfaceZoom).toBe(1.25);
    expect(parsePreferences({ interfaceZoom: 0.8 }).interfaceZoom).toBe(0.8);
    for (const interfaceZoom of [1.3, 0.5, 3, "1.1", null]) {
      expect(parsePreferences({ interfaceZoom }).interfaceZoom).toBe(1);
    }
  });

  it("keeps valid fields and replaces invalid ones with defaults", () => {
    expect(
      parsePreferences({
        theme: "light",
        editorLevel: "expert",
        panelLayout: { "shell.columns": { left: 20, center: 60, right: 20 } },
        unknown: true,
      }),
    ).toEqual({
      theme: "light",
      editorLevel: "simple",
      panelLayout: { "shell.columns": { left: 20, center: 60, right: 20 } },
      window: null,
      canvas: DEFAULT_PREFERENCES.canvas,
      add: DEFAULT_PREFERENCES.add,
      editPanel: DEFAULT_PREFERENCES.editPanel,
      versionsKept: 20,
      onboarding: { tour: "new", tipsSeen: [], showTips: true },
      interfaceZoom: 1,
      reportDraft: "",
    });
    expect(parsePreferences({ panelLayout: { group: { panel: 250 } } }).panelLayout).toEqual({});
    // Versions kept (P3): 5 to 100, else the default 20.
    expect(parsePreferences({ versionsKept: 50 }).versionsKept).toBe(50);
    expect(parsePreferences({ versionsKept: 2 }).versionsKept).toBe(20);
    expect(parsePreferences({ versionsKept: 20.5 }).versionsKept).toBe(20);
    // A device too narrow for the canvas makes the canvas preferences the defaults.
    const device = { id: "phone", name: "Old phone", width: 240, height: 320 };
    expect(
      parsePreferences({ canvas: { ...DEFAULT_PREFERENCES.canvas, devices: [device] } }).canvas,
    ).toEqual(DEFAULT_PREFERENCES.canvas);
    const tooMany = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`g${i}`, {}]));
    expect(parsePreferences({ panelLayout: tooMany }).panelLayout).toEqual({});
  });

  it("keeps Report a Problem's message until it's cleared, or none if it's too long (OL-10)", () => {
    expect(parsePreferences({ reportDraft: "The menu froze" }).reportDraft).toBe("The menu froze");
    expect(parsePreferences({ reportDraft: "x".repeat(6001) }).reportDraft).toBe("");
    expect(parsePreferences({}).reportDraft).toBe("");
  });

  it("keeps the update channel the person chose, and leaves it out if none or invalid (5.2)", () => {
    expect(parsePreferences({ updateChannel: "beta" }).updateChannel).toBe("beta");
    expect(parsePreferences({ updateChannel: "stable" }).updateChannel).toBe("stable");
    for (const raw of [{}, { updateChannel: "nightly" }, { updateChannel: null }]) {
      expect(parsePreferences(raw)).not.toHaveProperty("updateChannel");
    }
  });

  it("keeps the Add panel's favourites and recently used, or none if the list is invalid", () => {
    const add = { favourites: ["Faq", "shared-hours"], recent: ["Hero"] };
    expect(parsePreferences({ add }).add).toEqual(add);
    expect(parsePreferences({ add: { favourites: [""], recent: [] } }).add).toEqual(
      DEFAULT_PREFERENCES.add,
    );
    expect(
      parsePreferences({ add: { favourites: [], recent: Array(7).fill("Hero") } }).add,
    ).toEqual(DEFAULT_PREFERENCES.add);
  });

  it("keeps the Edit panel's closed option groups by component type, or none if invalid (UX-13)", () => {
    const editPanel = { closedGroups: { Heading: ["style:spacing", "style:appearance"] } };
    expect(parsePreferences({ editPanel }).editPanel).toEqual(editPanel);
    expect(parsePreferences({ editPanel: { closedGroups: { Heading: [""] } } }).editPanel).toEqual(
      DEFAULT_PREFERENCES.editPanel,
    );
    expect(parsePreferences({}).editPanel).toEqual({ closedGroups: {} });
  });

  it("keeps where the person is with the tour and tips, or starts them over if invalid (OB-6)", () => {
    const onboarding = { tour: "skipped", tipsSeen: ["firstSelection"], showTips: false };
    expect(parsePreferences({ onboarding }).onboarding).toEqual(onboarding);
    // A file from before 5.4a has none: the tour is new, no tip has been seen.
    expect(parsePreferences({ theme: "light" }).onboarding).toEqual(DEFAULT_PREFERENCES.onboarding);
    expect(parsePreferences({ onboarding: { ...onboarding, tour: "later" } }).onboarding).toEqual(
      DEFAULT_PREFERENCES.onboarding,
    );
  });
});

describe("openPreferencesStore", () => {
  const tempDir = tempDirFactory();
  let file: string;

  beforeEach(() => {
    file = join(tempDir(), "preferences.json");
  });

  it("starts from the defaults when there is no file", async () => {
    const store = await openPreferencesStore(file);

    expect(store.get()).toEqual(DEFAULT_PREFERENCES);
  });

  it("starts from the defaults when the file is not JSON", async () => {
    writeFileSync(file, "{ not json");

    expect((await openPreferencesStore(file)).get()).toEqual(DEFAULT_PREFERENCES);
  });

  it("saves a change and reads it back next time", async () => {
    const store = await openPreferencesStore(file);

    const saved = await store.set({ theme: "light" });

    expect(saved).toEqual({ ...DEFAULT_PREFERENCES, theme: "light" });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(saved);
    expect((await openPreferencesStore(file)).get().theme).toBe("light");
  });

  it("remembers the window, and forgets an invalid one", async () => {
    const window = { maximized: false, bounds: { x: 10, y: 20, width: 1100, height: 700 } };
    const store = await openPreferencesStore(file);

    await store.set({ window });
    await store.set({ theme: "light" });

    expect((await openPreferencesStore(file)).get().window).toEqual(window);
    expect(parsePreferences({ window: { maximized: "yes" } }).window).toBeNull();
  });

  it("applies quick successive changes in order", async () => {
    const store = await openPreferencesStore(file);

    const first = store.set({ theme: "light" });
    const second = store.set({ editorLevel: "advanced" });
    await Promise.all([first, second]);

    expect((await openPreferencesStore(file)).get()).toEqual({
      ...DEFAULT_PREFERENCES,
      theme: "light",
      editorLevel: "advanced",
    });
  });

  it("is idle only once every save asked for is written, as quitting waits for (#740)", async () => {
    const store = await openPreferencesStore(file);
    // A panel resized with the arrow keys: one save a step, none awaited.
    for (let step = 1; step <= 10; step += 1) {
      void store.set({ panelLayout: { "shell.left": { tabs: 60 - step, lower: 40 + step } } });
    }

    await store.idle();

    expect(JSON.parse(readFileSync(file, "utf8")).panelLayout).toEqual({
      "shell.left": { tabs: 50, lower: 50 },
    });
  });

  it("keeps saving after a write fails", async () => {
    // A file where the folder should be, so the first write fails.
    const folder = join(tempDir(), "later");
    writeFileSync(folder, "");
    const store = await openPreferencesStore(join(folder, "preferences.json"));
    await expect(store.set({ theme: "light" })).rejects.toThrow();

    rmSync(folder);
    mkdirSync(folder);
    await store.set({ editorLevel: "advanced" });

    expect(JSON.parse(readFileSync(join(folder, "preferences.json"), "utf8"))).toMatchObject({
      theme: "light",
      editorLevel: "advanced",
    });
  });

  it("refuses an invalid change and keeps the preferences as they were", async () => {
    const store = await openPreferencesStore(file);

    // @ts-expect-error: not a theme.
    expect(() => store.set({ theme: "blue" })).toThrow();
    expect(store.get()).toEqual(DEFAULT_PREFERENCES);
  });
});

describe("registerPreferencesHandlers", () => {
  it("serves prefs:get and prefs:set to the app's own page, and reports changes", async () => {
    const fake = fakeIpc();
    const store = {
      get: vi.fn(() => DEFAULT_PREFERENCES),
      set: vi.fn(async () => ({ ...DEFAULT_PREFERENCES, theme: "light" as const })),
    };
    const onChange = vi.fn();
    registerPreferencesHandlers(fake.ipc, trustedSender, store, onChange);

    await expect(fake.invoke(ipcContract.getPreferences)).resolves.toEqual(DEFAULT_PREFERENCES);
    await expect(
      fake.invoke(ipcContract.setPreferences, { theme: "light" }),
    ).resolves.toMatchObject({
      theme: "light",
    });
    expect(store.set).toHaveBeenCalledWith({ theme: "light" });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ theme: "light" }));
    // A request the contract refuses, sent as it is.
    await expect(fake.invokeRaw(ipcContract.setPreferences, { theme: "blue" })).rejects.toThrow(
      IPC_FAILED,
    );
  });
});
