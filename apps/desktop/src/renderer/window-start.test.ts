import { t } from "@webforge/i18n";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary, ReadSiteResult } from "../shared/ipc/project.js";
import { openFailureMessage } from "../shared/open-failure.js";
import { reportFailure } from "./log.js";
import { fakePreloadApi } from "./testing/preload.js";
import { showWindow, windowStart } from "./window-start.js";

vi.mock("./log.js", () => ({ reportFailure: vi.fn() }));

const current: ProjectSummary = {
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
};
const showEditor = vi.fn();
const editorFor = vi.fn(async () => showEditor);
const load = vi.fn(async () => ({ editorFor }));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.mocked(reportFailure).mockClear());

/** A window starting with `current` open, its contents and state read as given. */
const start = (
  readSite: () => Promise<ReadSiteResult>,
  getUiState: () => Promise<{ editorMode: "content" } | null> = async () => ({
    editorMode: "content",
  }),
) => windowStart({ getCurrent: async () => current, readSite, getUiState }, load);

describe("windowStart (#3162)", () => {
  it("starts on the editor, with the site and its state", async () => {
    expect(await start(async () => ({ status: "empty" }))).toEqual({ editor: showEditor });
    expect(editorFor).toHaveBeenCalledWith(current, { status: "empty" }, { editorMode: "content" });
  });

  it("reads nothing more, the editor's code included, with no site open (#896)", async () => {
    const readSite = vi.fn();
    const getUiState = vi.fn();
    expect(await windowStart({ getCurrent: async () => null, readSite, getUiState }, load)).toEqual(
      {},
    );
    expect(load).not.toHaveBeenCalled();
    expect(readSite).not.toHaveBeenCalled();
  });

  it.each([
    ["damaged", "corrupt"],
    // Never "damaged": its file is whole.
    ["invalid", "unknown"],
    ["newer-format", "newer-format"],
    ["older-format", "older-format"],
  ] as const)("says why a site can't be shown: %s", async (reason, said) => {
    expect(await start(async () => ({ status: "failed", reason }))).toEqual({
      failed: openFailureMessage({ reason: said }),
    });
    expect(editorFor).not.toHaveBeenCalled();
  });

  it("says so when the read itself fails, and logs it", async () => {
    const gone = new Error("gone");
    expect(await start(() => Promise.reject(gone))).toEqual({
      failed: openFailureMessage({ reason: "unknown" }),
    });
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("project.readSite", gone);
  });

  it("opens the site all the same without its editor state", async () => {
    const gone = new Error("gone");
    const read = async () => ({ status: "empty" }) as const;
    expect(await start(read, () => Promise.reject(gone))).toEqual({ editor: showEditor });
    expect(editorFor).toHaveBeenCalledWith(current, { status: "empty" }, null);
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("project.getUiState", gone);
  });

  it("leaves a failure to load the editor to the window, as nothing works without it", async () => {
    load.mockRejectedValueOnce(new Error("no chunk"));
    await expect(start(async () => ({ status: "empty" }))).rejects.toThrow("no chunk");
  });
});

describe("showWindow (#887)", () => {
  it("reports a start that fails, and draws a way to try again", async () => {
    const lost = new Error("no preferences");
    const render = vi.fn();
    const reportError = vi.fn();
    const api = fakePreloadApi({ prefs: { get: () => Promise.reject(lost) } });

    await showWindow({ root: { render }, api, loadEditor: load, reportError });

    expect(reportError).toHaveBeenCalledExactlyOnceWith("uncaught-error", lost);
    expect(render).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(render.mock.calls[0]?.[0])).toContain(t("app.startFailed.reload"));
  });
});
