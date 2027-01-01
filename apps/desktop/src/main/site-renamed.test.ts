import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSite, type SiteDoc, siteDocuments } from "@webforge/model";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import type { MessageBoxOptions } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectChannels } from "../shared/ipc/project.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { projectFeature } from "./project-ipc.js";
import type { ProjectSession } from "./project-session.js";
import {
  newSiteOf,
  projectDepsForTest,
  scoped,
  sessionForTest,
  siteFileWithVersion,
} from "./project-session.test-helper.js";
import { createRecentSites, recentSitesFeature } from "./recent-sites.js";
import { createUnsavedQuestion, type UnsavedQuestionDeps } from "./unsaved-question.js";

// A site renamed in Site Settings (#3147): each place main names it has the new name, from the
// saves alone.

const tempDir = tempDirFactory();
let dir: string;
let session: ProjectSession;

const siteNamed = (name: string): SiteDoc =>
  createSite({ name, language: "en", homeTitle: "Home", notFoundTitle: "Oops" });
const made = siteNamed("Rosa's Bakery");

/** Saves the open site's settings with `name`, as Site Settings, Undo or a restore does. */
async function rename(name: string) {
  const site = {
    ...made,
    settings: { ...made.settings, general: { ...made.settings.general, name } },
  };
  const document = siteDocuments(site).find(({ id }) => id === "settings");
  if (document === undefined) throw new Error("No settings document");
  expect(await session.commit([{ type: "put", ...document }])).toEqual({ status: "saved" });
}

beforeEach(async () => {
  dir = tempDir();
  session = sessionForTest();
  await session.create(join(dir, "bakery.wforge"), newSiteOf("Rosa's Bakery", made));
});

afterEach(() => session.close());

describe("a renamed site (#3147)", () => {
  it("is called by its new name, and by its old one once that's undone", async () => {
    expect(session.current()?.name).toBe("Rosa's Bakery");
    await rename("Rosa's Café");
    expect(session.current()?.name).toBe("Rosa's Café");
    await rename("Rosa's Bakery");
    expect(session.current()?.name).toBe("Rosa's Bakery");
  });

  it("has a restored version's name once that's saved", async () => {
    await session.close();
    const path = join(dir, "restored.wforge");
    const id = siteFileWithVersion(path, made);
    await session.open(path);
    await rename("Rosa's Café");

    const version = await scoped(session).readVersionSite(id);
    if (version.status !== "ok") throw new Error("The version can't be read");
    await session.commit(
      siteDocuments(version.site).map((document) => ({ type: "put" as const, ...document })),
    );

    expect(session.current()?.name).toBe("Rosa's Bakery");
  });

  it("keeps its new name in Recent as it's saved, and when it's opened again", async () => {
    const recent = createRecentSites({ dir: join(dir, "user-data") });
    const { site } = recentSitesFeature(recent, session);
    session.listen(site ?? {});
    const path = session.currentPath() ?? "";
    await session.open(path);
    const names = async () => {
      await recent.idle();
      return (await recent.list()).map(({ name }) => name);
    };
    expect(await names()).toEqual(["Rosa's Bakery"]);

    await rename("Rosa's Café");
    expect(await names()).toEqual(["Rosa's Café"]);

    await session.open(path);
    expect(await names()).toEqual(["Rosa's Café"]);
  });

  it("is offered under its new name for its ZIP and its copy from before an update", async () => {
    const kept = join(dir, "kept.wforge");
    writeFileSync(kept, "kept");
    const offered: string[] = [];
    const choose = async (name: string) => {
      offered.push(name);
      return undefined;
    };
    const { ipc, invoke } = fakeIpc();
    projectFeature(
      projectDepsForTest({
        session,
        dialogs: {
          chooseNewProjectPath: choose,
          chooseProjectToOpen: async () => undefined,
          chooseKeptCopyToSave: choose,
          chooseSiteZipToSave: choose,
          chooseSiteZipToOpen: async () => undefined,
        },
        keptCopies: {
          backups: {
            keptBeforeUpdate: () => ({
              path: kept,
              keptAt: new Date("2026-12-01T09:00:00.000Z"),
              size: 4,
              // Formats no release is listed for, so its name says only when it's from.
              fileFormat: 1,
              siteFormat: 1,
            }),
          },
          version: "0.7.0",
        },
      }),
    ).register?.(ipc, trustedSender);
    await rename("Rosa's Café");
    const sessionId = session.current()?.sessionId ?? "";

    await invoke(projectChannels.saveZip, sessionId);
    await invoke(projectChannels.saveKeptCopy, sessionId);

    expect(offered).toEqual(["Rosa's Café", "Rosa's Café (from before the update)"]);
  });

  it.each([
    ["typed", "Rosa's Café", "“Rosa's Café” is about to close"],
    ["on several lines", "Rosa's\nCafé\u2028!", "“Rosa's Café !” is about to close"],
    ["that turns words round", "\u202EéfaC", "“éfaC” is about to close"],
    ["as long as one may be", "A".repeat(100), `“${"A".repeat(100)}” is about to close`],
    ["of spaces only", "   ", "“My site” is about to close"],
    ["nobody can see", "\u200B\u202E", "“My site” is about to close"],
  ])("is named in the question about unsaved changes: a name %s", async (_, name, start) => {
    const showMessageBox = vi.fn(async (_options: MessageBoxOptions) => ({ response: 0 }));
    const ask = createUnsavedQuestion({
      lifecycle: { focusMainWindow: () => undefined },
      dialog: { showMessageBox } as unknown as UnsavedQuestionDeps["dialog"],
      siteName: () => session.current()?.name,
    });
    await rename(name);

    await ask();

    expect(showMessageBox.mock.lastCall?.[0].detail).toContain(start);
  });
});
