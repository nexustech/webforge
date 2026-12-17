import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WindowContext } from "../editor/areas.js";
import { setFailureLog } from "../log.js";
import { fakePreloadApi } from "../testing/preload.js";
import { siteCheckArea } from "./area.js";
import type { registerSiteCheckPanel } from "./register-site-check-panel.js";

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast,
}));
vi.mock("../storage/index.js", () => ({ siteSession: () => "opening-1" }));
// The panel, as the area sets it up: what it's given is what this tests.
const panel = vi.hoisted(() => ({ options: undefined as unknown }));
vi.mock("./register-site-check-panel.js", () => ({
  registerSiteCheckPanel: (_panels: unknown, options: unknown) => {
    panel.options = options;
    return () => undefined;
  },
}));

afterEach(() => {
  setFailureLog(undefined);
  vi.clearAllMocks();
});

/** The failure log, watched. */
function watchLog() {
  const failures = vi.fn(async (_context: string, _code: string) => null);
  setFailureLog(failures);
  return failures;
}

/** Site Check's Ignore save, made over `api` as the window makes it. */
function ignoredSave(api: WindowContext["api"]) {
  const provision = siteCheckArea.provides?.[0];
  const made = provision?.make({ api, siteUiState: undefined } as unknown as WindowContext) as
    | { save: (ignored: readonly string[]) => Promise<boolean> }
    | undefined;
  if (made === undefined) throw new Error("no ignored save");
  return made.save;
}

describe("Site Check's Ignore, remembered with the site (#2077)", () => {
  it("answers that it was remembered, and says nothing", async () => {
    const failures = watchLog();
    const api = fakePreloadApi({
      project: { setUiState: vi.fn(async () => ({ status: "saved" as const })) },
    });
    await expect(ignoredSave(api)(["altText:x"])).resolves.toBe(true);
    expect(api.project.setUiState).toHaveBeenCalledExactlyOnceWith("opening-1", {
      siteCheckIgnored: ["altText:x"],
    });
    expect(failures).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so when main can't remember it, and logs why", async () => {
    const failures = watchLog();
    const api = fakePreloadApi({
      project: { setUiState: async () => ({ status: "failed", reason: "unknown" }) },
    });
    await expect(ignoredSave(api)(["altText:x"])).resolves.toBe(false);
    expect(failures).toHaveBeenCalledExactlyOnceWith("siteCheck.ignored", "AnsweredFalse unknown");
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("siteCheck.ignore.failed"));
  });

  it("keeps it for a read-only site, which can't remember it, and says how to", async () => {
    const failures = watchLog();
    const api = fakePreloadApi({
      project: { setUiState: async () => ({ status: "failed", reason: "read-only" }) },
    });
    await expect(ignoredSave(api)(["altText:x"])).resolves.toBe(true);
    expect(failures).toHaveBeenCalledExactlyOnceWith(
      "siteCheck.ignored",
      "AnsweredFalse read-only",
    );
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("siteCheck.ignore.readOnly"));
  });

  it("says so when the call fails, and logs it by its code", async () => {
    const failures = watchLog();
    const api = fakePreloadApi({
      project: { setUiState: () => Promise.reject(new Error("IPC down")) },
    });
    await expect(ignoredSave(api)(["altText:x"])).resolves.toBe(false);
    expect(failures).toHaveBeenCalledExactlyOnceWith("siteCheck.ignored", "Error");
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("siteCheck.ignore.failed"));
  });
});

describe("a Site Check guide's page (#2077)", () => {
  /** The area registered over `openGuide`, and the guide opener it gives the panel. */
  function openGuideWith(openGuide: () => Promise<boolean>) {
    const api = fakePreloadApi({ app: { openGuide } });
    const services = new Map<unknown, unknown>([
      [siteCheckArea.provides?.[0]?.service, { initial: [], save: async () => true }],
    ]);
    siteCheckArea.register({
      api,
      windowDialogs: { register: () => () => undefined },
      use: (service: unknown) => services.get(service) ?? {},
    } as unknown as WindowContext);
    const options = panel.options as Parameters<typeof registerSiteCheckPanel>[1] | undefined;
    if (options === undefined) throw new Error("no panel");
    return options.openGuide;
  }

  it("says so when the page didn't open, or opening it failed, and logs each", async () => {
    const failures = watchLog();
    openGuideWith(async () => false)("businessProfile");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(t("siteCheck.guide.failed")));
    openGuideWith(() => Promise.reject(new Error("IPC down")))("businessProfile");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(failures.mock.calls).toEqual([
      ["siteCheck.guide", "AnsweredFalse not-opened"],
      ["siteCheck.guide", "Error"],
    ]);
  });
});
