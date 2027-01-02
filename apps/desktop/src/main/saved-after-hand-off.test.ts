import { existsSync } from "node:fs";
import { join } from "node:path";
import { createSite } from "@webforge/model";
import { ProjectStore, writeSiteZip } from "@webforge/storage";
import { TEMPLATES_DIR } from "@webforge/templates/node";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectChannels } from "../shared/ipc/project.js";
import { versionsChannels } from "../shared/ipc/versions.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import type { LastSave } from "./flush-on-close.js";
import { createHandOff } from "./hand-off.js";
import { shippedTemplateReader } from "./new-site.js";
import { projectFeature } from "./project-ipc.js";
import { projectDepsForTest, sessionForTest } from "./project-session.test-helper.js";
import { inlineSiteReaders } from "./site/site-readers.test-helper.js";
import { createSiteSwitch } from "./site/site-switch.js";
import type { LeavingChoice } from "./unsaved-question.js";
import { versionsFeature } from "./versions-ipc.js";

const tempDir = tempDirFactory();

/** A site's file, with a page and a version, as Save would leave it. */
function siteFile(dir: string, name: string): string {
  const path = join(dir, `${name}.wforge`);
  const store = ProjectStore.create(path, { name });
  store.saveSite(createSite({ name, language: "en", homeTitle: "Home", notFoundTitle: "Oops" }));
  store.saveVersion("Before the change", "manual");
  store.close();
  return path;
}

/**
 * The app's own session, queue, site switch and hand-off, around a window that shows the site it
 * loaded for, as the editor's does, and starts over when it's told to. Its Save and Open dialogs
 * wait for `save`; `flush` says whether the open site's changes could be saved. `recent` is the one
 * site in Recent.
 */
function setUp(dir: string, open: string, recent?: string) {
  const session = sessionForTest();
  const fake = fakeIpc();
  const window = { shows: undefined as string | undefined, loads: 0 };
  const load = () => {
    window.loads += 1;
    window.shows = session.current()?.sessionId;
    siteSwitch.page.loading();
  };
  let save: (path: string | undefined) => void = () => undefined;
  const choosePath = vi.fn(
    () =>
      new Promise<string | undefined>((resolve) => {
        save = resolve;
      }),
  );
  const dialogUp = () => vi.waitFor(() => expect(choosePath).toHaveBeenCalled());
  const askUnsaved = vi.fn(async (): Promise<LeavingChoice> => "stay");
  const requestFlush = vi.fn(async (): Promise<LastSave> => ({ save: "saved", dialog: false }));
  const failed = vi.fn(async () => false);
  const readers = inlineSiteReaders();
  const siteSwitch = createSiteSwitch({
    currentPath: () => session.currentPath(),
    publishing: () => false,
    readers,
    requestFlush,
    answers: () => true,
    question: { ask: async ({ unsaved }) => (unsaved ? askUnsaved() : new Set()) },
    capture: async () => undefined,
    recent: { saveThumbnail: async () => undefined },
    pageReplaced: (result) => handOff.answered(result),
  });
  const handOff = createHandOff({
    currentPath: () => session.currentPath(),
    leaveSite: siteSwitch.leaveSite,
    queue: siteSwitch.switches.queue,
    open: (path) => session.open(path),
    chooseSite: async () => undefined,
    focus: () => undefined,
    show: (reload) => {
      if (reload) load();
    },
    failed,
  });
  const dialogs = {
    chooseNewProjectPath: choosePath,
    chooseProjectToOpen: choosePath,
    chooseSiteZipToSave: async () => undefined,
    chooseSiteZipToOpen: async () => join(dir, "Rosa.zip"),
    chooseKeptCopyToSave: async () => undefined,
  };
  projectFeature(
    projectDepsForTest({
      session,
      dialogs,
      recent: { ...projectDepsForTest({ session, dialogs }).recent, pathOf: async () => recent },
      template: shippedTemplateReader(TEMPLATES_DIR),
      ...siteSwitch.switches,
    }),
  ).register(fake.ipc, trustedSender);
  versionsFeature({
    session,
    dialogs,
    ...siteSwitch.switches,
    pictureOf: async () => undefined,
    saved: () => undefined,
    versionsKept: async () => 30,
    flush: async () => "saved",
    slowSaveMs: 0,
  }).register?.(fake.ipc, trustedSender);
  return {
    session,
    handOff,
    window,
    load,
    askUnsaved,
    requestFlush,
    failed,
    invoke: fake.invoke,
    start: async () => {
      await session.open(open);
      load();
    },
    dialogUp,
    /** Answers the dialog, once it's up. */
    answerSave: async (path: string | undefined) => {
      await dialogUp();
      save(path);
    },
  };
}

describe("a site saved from a dialog that outlived the page that asked (#3162)", () => {
  const routes = ["New Site", "Open a Site", "Open Site from ZIP", "Open as New Site"] as const;

  const apps: Pick<ReturnType<typeof setUp>, "session">[] = [];
  afterEach(async () => {
    for (const { session } of apps.splice(0)) await session.close();
  });

  /** Asks for another site by `route`, up to its Save or Open dialog, with the first site open. */
  async function asked(route: (typeof routes)[number]) {
    const dir = tempDir();
    const bakery = siteFile(dir, "Bakery");
    const florist = siteFile(dir, "Florist");
    const zipped = ProjectStore.open(bakery);
    await writeSiteZip(zipped, join(dir, "Rosa.zip"));
    zipped.close();
    const app = setUp(dir, bakery);
    await app.start();
    const sessionId = app.session.current()?.sessionId ?? "";
    const request = async () => {
      if (route === "New Site") {
        return app.invoke(projectChannels.create, { name: "Cafe", theme: "bistro" });
      }
      if (route === "Open a Site") {
        siteFile(dir, "Cafe");
        return app.invoke(projectChannels.open);
      }
      if (route === "Open Site from ZIP") return app.invoke(projectChannels.openZip);
      const listed = await app.invoke(versionsChannels.list, sessionId);
      const id = listed.status === "ok" ? listed.versions[0]?.id : undefined;
      return app.invoke(versionsChannels.openAsNewSite, sessionId, id ?? "", "Cafe");
    };
    const result = { ...app, answer: request(), florist, made: join(dir, "Cafe.wforge") };
    apps.push(result);
    return result;
  }

  it.each(routes)("shows the site %s comes to, after another was handed over", async (route) => {
    const { session, handOff, window, dialogUp, answerSave, answer, florist, made } =
      await asked(route);
    await dialogUp();
    await handOff.open(florist);
    expect(window.loads).toBe(2);

    await answerSave(made);
    await answer;

    expect(session.currentPath()).toBe(made);
    // What the window shows is what main has open: changes made in it are saved.
    expect(window.shows).toBe(session.current()?.sessionId);
    expect(window.loads).toBe(3);
  });

  it.each(routes)(
    "leaves it to the page that asked by %s, while it's still there",
    async (route) => {
      const { window, answerSave, answer, made } = await asked(route);

      await answerSave(made);

      expect(await answer).toMatchObject({ status: "opened" });
      // Its page starts over by itself.
      expect(window.loads).toBe(1);
    },
  );

  it("changes nothing when the Save dialog is cancelled after a hand-off", async () => {
    const { session, handOff, window, dialogUp, answerSave, answer, florist, failed } =
      await asked("New Site");
    await dialogUp();
    await handOff.open(florist);

    await answerSave(undefined);

    expect(await answer).toEqual({ status: "canceled" });
    expect(session.currentPath()).toBe(florist);
    expect(window.loads).toBe(2);
    expect(failed).not.toHaveBeenCalled();
  });

  it("says why the site couldn't be made, as the page that asked can't", async () => {
    const { session, handOff, dialogUp, answerSave, answer, florist, made, failed } =
      await asked("New Site");
    await dialogUp();
    await handOff.open(florist);

    // In a folder that isn't there.
    await answerSave(join(made, "gone", "Cafe.wforge"));

    expect(await answer).toMatchObject({ status: "failed" });
    expect(failed).toHaveBeenCalledOnce();
    expect(session.currentPath()).toBe(florist);
  });

  it("shows the recent site chosen while another was being handed over", async () => {
    const dir = tempDir();
    const cafe = siteFile(dir, "Cafe");
    const app = setUp(dir, siteFile(dir, "Bakery"), cafe);
    apps.push(app);
    await app.start();

    // Clicked before the window has started over with the site handed to it.
    const handedOver = app.handOff.open(siteFile(dir, "Florist"));
    const answer = app.invoke(projectChannels.openRecent, "0".repeat(32));
    await handedOver;
    await answer;

    expect(app.session.currentPath()).toBe(cafe);
    expect(app.window.shows).toBe(app.session.current()?.sessionId);
  });

  it.each(["stay", "leave"] as const)(
    "asks about the site handed over when its changes can't be saved: %s (#3018)",
    async (choice) => {
      const app = await asked("New Site");
      const { session, handOff, window, dialogUp, answerSave, answer, florist, made } = app;
      await dialogUp();
      await handOff.open(florist);
      app.requestFlush.mockResolvedValue({ save: "not-saved", dialog: false });
      app.askUnsaved.mockResolvedValue(choice === "stay" ? "stay" : new Set(["unsaved"]));

      await answerSave(made);
      const result = await answer;

      expect(app.askUnsaved).toHaveBeenCalledOnce();
      // Keep Working: that site stays, no file is made, and nothing is said to have failed.
      expect(result.status).toBe(choice === "stay" ? "canceled" : "opened");
      expect(session.currentPath()).toBe(choice === "stay" ? florist : made);
      expect(existsSync(made)).toBe(choice === "leave");
      expect(window.shows).toBe(session.current()?.sessionId);
      expect(app.failed).not.toHaveBeenCalled();
    },
  );
});
