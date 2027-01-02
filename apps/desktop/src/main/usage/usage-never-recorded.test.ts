import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_THEME, type SiteSnapshot } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExportOutcome } from "../../shared/export-worker-protocol.js";
import { appChannels } from "../../shared/ipc/app.js";
import { mediaChannels } from "../../shared/ipc/media.js";
import { projectChannels } from "../../shared/ipc/project.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import type { ExportRequest } from "../../shared/ipc/site.js";
import { siteChannels } from "../../shared/ipc/site.js";
import { exportFeature } from "../export/export-ipc.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { createImports } from "../imports-under-way.js";
import { mediaCallsFeature } from "../media/media-ipc.js";
import { projectFeature } from "../project-ipc.js";
import type { ProjectSession } from "../project-session.js";
import { projectDepsForTest } from "../project-session.test-helper.js";
import { publishRunFeature } from "../publish/publish-run.js";
import { unwatchedFollowing } from "../publish/publish-run.test-helper.js";
import { setUsageSink } from "./usage.js";
import { usageFeature } from "./usage-feature.js";
import { createUsageSummary, USAGE_FILE } from "./usage-summary.js";

// The usage summary has no place for free text (BD-1): a site's name, its words and a file's name
// go through every call that counts something, and must reach no line of the file. A marker in
// each is looked for after a site is made, edited, exported, published and given files.
const MARKER = "test-only-marker-5d81ce";

const tempDir = tempDirFactory();
const SESSION = "11111111-1111-4111-8111-111111111111";

afterEach(() => {
  setUsageSink();
});

const snapshot: SiteSnapshot = {
  name: `${MARKER} Bakery`,
  language: "en",
  theme: { ...DEFAULT_THEME, preset: "light" },
  layout: { header: [], footer: [] },
  pages: [
    {
      id: "home",
      path: "index",
      title: `${MARKER} Home`,
      doc: {
        root: { props: {} },
        content: [{ type: "Text", props: { id: "text", text: `<p>${MARKER}</p>` } }],
      },
    },
  ],
  media: [],
};

describe("the usage summary holds nothing of a site (BD-1)", () => {
  it("not its name, its words nor a file's name, made, edited, exported and published", async () => {
    const dir = tempDir();
    const summary = createUsageSummary({
      dir,
      lists: async () => ({ components: ["Text"], rules: [], tools: [] }),
    });
    // Main's own registration and sender check, called from the app's page (#1981).
    const { ipc, invoke } = fakeIpc();
    const feature = usageFeature({
      make: async () => summary,
      startupMs: () => 1500,
      // Diagnostics, which nothing here opens.
      diagnostics: {
        crashReports: () => [],
        folder: dir,
        openPath: async () => "",
        chooseFile: async () => undefined,
        writeFile: async () => undefined,
      },
    });
    feature.register?.(ipc, trustedSender);
    feature.started?.();

    // Made: named, and told about, with the marker.
    const project = {
      sessionId: SESSION,
      name: snapshot.name,
      fileName: `${MARKER}.wforge`,
      formatVersion: 17,
      syncService: null,
    };
    const session = {
      create: vi.fn(async () => ({ status: "opened", project })),
      staleReason: () => undefined,
      commit: vi.fn(async () => ({ status: "failed", reason: "read-only" })),
      forSession: () => ({}),
    };
    projectFeature(
      projectDepsForTest({
        session: session as unknown as ProjectSession,
        dialogs: {
          chooseNewProjectPath: async () => `/sites/${MARKER}.wforge`,
          chooseProjectToOpen: async () => undefined,
          chooseKeptCopyToSave: async () => undefined,
          chooseSiteZipToSave: async () => undefined,
          chooseSiteZipToOpen: async () => undefined,
        },
      }),
    ).register?.(ipc, trustedSender);
    await invoke(projectChannels.create, {
      name: snapshot.name,
      theme: "bistro",
      template: "cafe",
      about: `We bake for ${MARKER}`,
    });
    // And from an AI app's brief, with its style brief (#2773).
    await invoke(projectChannels.create, {
      name: snapshot.name,
      theme: "bistro",
      template: "cafe",
      styleBrief: `Warm, for ${MARKER}`,
      fromBrief: true,
    });

    // Edited: its first change, and one that couldn't be saved.
    feature.site?.opened?.({} as never, `/sites/${MARKER}.wforge`);
    feature.site?.committed?.();
    // Renamed (#3147): what the save holds is never counted.
    const { settings } = testSite();
    await invoke(projectChannels.commit, SESSION, [
      {
        type: "put",
        id: "settings",
        kind: "settings",
        content: { ...settings, general: { ...settings.general, name: `${MARKER} Café` } },
      },
    ]);

    // Exported: once refused for a page named with the marker, once done.
    const outcomes: ExportOutcome[] = [
      { type: "failed", code: "reserved-name", detail: "reserved", page: snapshot.pages[0]?.title },
      {
        type: "exported",
        pages: 1,
        files: 3,
        bytes: 900,
        warnings: [{ code: "broken-link", page: "index", detail: MARKER }],
        warningCount: 1,
        durationMs: 80,
      },
    ];
    exportFeature({
      dialogs: {
        chooseExportFolder: async () => `/exports/${MARKER}`,
        chooseExportZip: async () => undefined,
      },
      runExport: async () => outcomes.shift() ?? { type: "cancelled" },
      checkPageSizes: async () => ({ type: "cancelled" }),
      sendProgress: () => undefined,
      site: () => ({
        staleReason: () => undefined,
        readMedia: async () => undefined,
        exportChoices: async () => ({
          format: "folder",
          minify: false,
          developerFiles: false,
          askWebAddress: false,
        }),
        setExportChoices: async () => undefined,
      }),
      open: async () => "opened",
      show: async () => "opened",
    }).register?.(ipc, trustedSender);
    const exportRequest: ExportRequest = {
      snapshot,
      media: [
        {
          id: "photo",
          name: `${MARKER}-photo`,
          mimeType: "image/jpeg",
          hash: "a".repeat(64),
          alt: MARKER,
        },
      ],
      choices: { format: "folder", minify: false, developerFiles: false, askWebAddress: false },
      output: { minify: false, developerFiles: false },
    };
    await invoke(
      siteChannels.export,
      SESSION,
      exportRequest,
      "44444444-4444-4444-8444-444444444441",
    );
    await invoke(
      siteChannels.export,
      SESSION,
      exportRequest,
      "44444444-4444-4444-8444-444444444442",
    );

    // Published: a failure whose error carries the marker.
    publishRunFeature({
      ...unwatchedFollowing(),
      netlifyApi: undefined,
      site: () => ({
        withStore: async () => {
          throw new Error(`could not read ${MARKER}`);
        },
        staleReason: () => undefined,
        readMedia: async () => undefined,
        saveVersion: async () => ({ status: "failed", reason: "unknown" }),
      }),
      secrets: { signInFor: async () => undefined },
      trusted: async () => () => false,
      fontsOf: async () => ({ fonts: [], families: [] }),
      runner: { publish: vi.fn() },
      sendProgress: vi.fn(),
      versionsKept: () => 30,
      flush: async () => "saved",
      openExternal: async () => undefined,
      holdManifest: () => () => undefined,
    } as never).register?.(ipc, trustedSender);
    await invoke(
      publishChannels.publish,
      SESSION,
      "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
      "1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f",
      { replaceOtherSite: false },
    );

    // Files: one the site couldn't take, named with the marker.
    mediaCallsFeature({
      session: {
        staleReason: () => undefined,
        forSession: () => ({
          importFile: async () => ({ status: "rejected", reason: "unsupported" }),
        }),
      } as never,
      dialogs: { chooseMediaFiles: async () => undefined },
      imports: createImports(() => undefined),
    }).register?.(ipc, trustedSender);
    await invoke(mediaChannels.import, SESSION, "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a", [
      { fileName: `${MARKER}.png`, data: new Uint8Array([1, 2, 3, 4]) },
    ]);

    // What the editor tells it: names shaped like a list's, but on none of its lists.
    await invoke(appChannels.recordUsage, { kind: "added", type: "Marker5d81ce" });
    await invoke(appChannels.recordUsage, { kind: "command", id: "site.export" });

    await feature.quit?.();
    const lines = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => readFileSync(join(dir, name), "utf8").split("\n"));

    expect(lines.join("\n")).not.toContain(MARKER);
    expect(lines.join("\n").toLowerCase()).not.toContain("marker");
    // And what it counted is there.
    const file = JSON.parse(readFileSync(join(dir, USAGE_FILE), "utf8"));
    expect(file).toMatchObject({
      sites: { started: { quickStart: 1 }, templates: { cafe: 2 }, firstEdits: 1, exports: 1 },
      failures: {
        export: { "reserved-name": 1 },
        publish: { unknown: 1 },
        save: { "read-only": 1 },
        files: { unsupported: 1 },
      },
      used: { commands: { "site.export": 1 }, added: {} },
      timings: { startup: [{ ms: 1500 }] },
    });
    expect(file.timings.export).toEqual([expect.objectContaining({ pages: 1, pictures: 1 })]);
  });
});
