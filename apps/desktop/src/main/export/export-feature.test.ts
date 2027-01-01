import { join } from "node:path";
import { DEFAULT_THEME, type SiteSnapshot } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { siteChannels } from "../../shared/ipc/site.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { siteContent } from "../site/site-content.test-helper.js";
import type { WorkerProcess } from "../worker-process.js";
import {
  createExportFeature,
  type ExportFeatureDeps,
  openExport,
  showExport,
} from "./export-feature.js";

const shell = () => ({
  showItemInFolder: vi.fn(),
  openPath: vi.fn(async (_path: string) => ""),
});

describe("openExport (3.1)", () => {
  it("shows a ZIP in the file manager, or says it's missing", async () => {
    const files = shell();
    const zip = join("C:", "Sites", "Bakery.zip");

    expect(await openExport(files, () => true)({ destination: zip, format: "zip" })).toBe("opened");
    expect(files.showItemInFolder).toHaveBeenCalledWith(zip);
    expect(await openExport(files, () => false)({ destination: zip, format: "zip" })).toBe(
      "missing",
    );
    expect(files.showItemInFolder).toHaveBeenCalledOnce();
  });

  it("opens a folder's home page, or says it's missing when that fails", async () => {
    const files = shell();
    const folder = join("C:", "Sites", "Bakery");

    expect(await openExport(files)({ destination: folder, format: "folder" })).toBe("opened");
    expect(files.openPath).toHaveBeenCalledWith(join(folder, "index.html"));

    files.openPath.mockResolvedValueOnce("Failed to open path");
    expect(await openExport(files)({ destination: folder, format: "folder" })).toBe("missing");
  });
});

describe("showExport (#1171)", () => {
  it("opens a folder in the file manager, or says it's missing", async () => {
    const files = shell();
    const folder = join("C:", "Sites", "Bakery");

    expect(await showExport(files, () => true)({ destination: folder, format: "folder" })).toBe(
      "opened",
    );
    expect(files.openPath).toHaveBeenCalledWith(folder);
    expect(await showExport(files, () => false)({ destination: folder, format: "folder" })).toBe(
      "missing",
    );
    files.openPath.mockResolvedValueOnce("Failed to open path");
    expect(await showExport(files, () => true)({ destination: folder, format: "folder" })).toBe(
      "missing",
    );
  });

  it("shows a ZIP file in its folder, or says it's missing", async () => {
    const files = shell();
    const zip = join("C:", "Sites", "Bakery.zip");

    expect(await showExport(files, () => true)({ destination: zip, format: "zip" })).toBe("opened");
    expect(files.showItemInFolder).toHaveBeenCalledWith(zip);
    expect(await showExport(files, () => false)({ destination: zip, format: "zip" })).toBe(
      "missing",
    );
    expect(files.openPath).not.toHaveBeenCalled();
  });
});

describe("createExportFeature (A12)", () => {
  const feature = (
    startWorker = vi.fn(),
    snapshotFor = vi.fn(async (sent: SiteSnapshot) => sent),
    drawOwn: ExportFeatureDeps["drawOwn"] = async () => ({ status: "drawn" }),
  ) =>
    createExportFeature({
      dialogs: {
        chooseExportFolder: vi.fn(async () => "C:/Sites/Bakery"),
        chooseExportZip: vi.fn(),
      },
      sendProgress: vi.fn(),
      site: () => ({
        staleReason: () => undefined,
        readMedia: async () => undefined,
        exportChoices: vi.fn(),
        setExportChoices: async () => {},
      }),
      startWorker,
      fontsOf: vi.fn(async () => ({ fonts: [], families: [] })),
      snapshotFor,
      drawOwn,
      shell: shell(),
    });

  it("handles the export calls", () => {
    const fake = fakeIpc();

    feature().register?.(fake.ipc, trustedSender);

    expect(fake.channels()).toContain(siteChannels.export.channel);
    expect(fake.channels()).toContain(siteChannels.cancelExport.channel);
  });

  it("starts no worker for a site that closes without exporting", () => {
    const startWorker = vi.fn();

    feature(startWorker).site?.closed?.();

    expect(startWorker).not.toHaveBeenCalled();
  });

  it("builds the snapshot with only the code its owner trusts (#649)", async () => {
    const posted: unknown[] = [];
    const worker = {
      postMessage: (message: unknown) => posted.push(message),
      on: () => worker,
      kill: () => true,
    } as unknown as WorkerProcess;
    const snapshot: SiteSnapshot = {
      name: "Bakery",
      language: "en",
      theme: { ...DEFAULT_THEME, preset: "light" },
      layout: { header: [], footer: [] },
      pages: [
        { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
      ],
      media: [],
      code: { css: "", js: "skim()", head: "", bodyEnd: "" },
    };
    const trusted = { ...snapshot, code: { css: "", js: "", head: "", bodyEnd: "" } };
    const fake = fakeIpc();
    feature(
      vi.fn(() => worker),
      vi.fn(async () => trusted),
    ).register?.(fake.ipc, trustedSender);

    void fake.invoke(
      siteChannels.export,
      "11111111-1111-4111-8111-111111111111",
      {
        snapshot,
        media: [],
        choices: { format: "folder", minify: false, developerFiles: false, askWebAddress: true },
        output: { minify: false, developerFiles: false },
      },
      "44444444-4444-4444-8444-444444444444",
    );

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      message: "job",
      job: { type: "export", snapshot: { code: trusted.code } },
    });
  });

  it("weighs the pages with only the code its owner trusts, its own components drawn (#2286)", async () => {
    const posted: unknown[] = [];
    const worker = {
      postMessage: (message: unknown) => posted.push(message),
      on: () => worker,
      kill: () => true,
    } as unknown as WorkerProcess;
    const { snapshot } = siteContent("Bakery");
    const trusted = { ...snapshot, name: "Only trusted code" };
    const drawings = { "a:1": { html: "<p>Cakes</p>" } };
    const ask = (drawn: Awaited<ReturnType<ExportFeatureDeps["drawOwn"]>>) => {
      const fake = fakeIpc();
      feature(
        vi.fn(() => worker),
        vi.fn(async () => trusted),
        async () => drawn,
      ).register?.(fake.ipc, trustedSender);
      return fake.invoke(
        siteChannels.pageSizes,
        "11111111-1111-4111-8111-111111111111",
        { snapshot, media: [] },
        "44444444-4444-4444-8444-444444444444",
      );
    };

    void ask({ status: "drawn", drawings });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      message: "job",
      job: { type: "page-sizes", snapshot: { name: "Only trusted code", drawings } },
    });

    await expect(ask({ status: "cancelled" })).resolves.toEqual({ status: "canceled" });
    expect(posted).toHaveLength(1);
  });

  it("writes nothing when one of the site's own components can't be drawn, or it's cancelled (C5)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const card = { item: "Price card", page: "Home" };
    for (const [drawn, result] of [
      [
        { status: "not-drawn", problem: { code: "not-drawn", ...card } },
        { status: "failed", reason: "not-drawn", ...card },
      ],
      [{ status: "cancelled" }, { status: "canceled" }],
    ] as const) {
      const startWorker = vi.fn();
      const fake = fakeIpc();
      feature(startWorker, undefined, async () => drawn).register?.(fake.ipc, trustedSender);
      const { snapshot } = siteContent("Bakery");

      expect(
        await fake.invoke(
          siteChannels.export,
          "11111111-1111-4111-8111-111111111111",
          {
            snapshot,
            media: [],
            choices: {
              format: "folder",
              minify: false,
              developerFiles: false,
              askWebAddress: true,
            },
            output: { minify: false, developerFiles: false },
          },
          "44444444-4444-4444-8444-444444444444",
        ),
      ).toEqual(result);
      expect(startWorker).not.toHaveBeenCalled();
    }
  });
});
