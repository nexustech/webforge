import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UiStateResult } from "../../shared/ipc-contract.js";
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

/** Site Check's Ignore save and its notice, made over `api` as the window makes them. */
function ignoredMemory(api: WindowContext["api"]) {
  const provision = siteCheckArea.provides?.[0];
  const made = provision?.make({ api, siteUiState: undefined } as unknown as WindowContext) as
    | { save: (ignored: readonly string[]) => Promise<boolean>; putBack: () => void }
    | undefined;
  if (made === undefined) throw new Error("no ignored save");
  return made;
}

/** The save, over a main that answers `answer`. */
const savingWith = (answer: () => Promise<UiStateResult>) =>
  ignoredMemory(fakePreloadApi({ project: { setUiState: answer } })).save;

describe("Site Check's Ignore, remembered with the site (#2077)", () => {
  it("answers that it was remembered, and says nothing", async () => {
    const failures = watchLog();
    const api = fakePreloadApi({
      project: { setUiState: vi.fn(async () => ({ status: "saved" as const })) },
    });
    await expect(ignoredMemory(api).save(["altText:x"])).resolves.toBe(true);
    expect(api.project.setUiState).toHaveBeenCalledExactlyOnceWith("opening-1", {
      siteCheckIgnored: ["altText:x"],
    });
    expect(failures).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("answers that main couldn't remember it, and logs why, leaving the notice to Site Check", async () => {
    const failures = watchLog();
    const save = savingWith(async () => ({ status: "failed", reason: "unknown" }));
    await expect(save(["altText:x"])).resolves.toBe(false);
    expect(failures).toHaveBeenCalledExactlyOnceWith("siteCheck.ignored", "AnsweredFalse unknown");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("answers that the call failed, and logs it by its code, leaving the notice to Site Check", async () => {
    const failures = watchLog();
    const save = savingWith(() => Promise.reject(new Error("IPC down")));
    await expect(save(["altText:x"])).resolves.toBe(false);
    expect(failures).toHaveBeenCalledExactlyOnceWith("siteCheck.ignored", "Error");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps it for a read-only site, says how to keep it once, and logs nothing", async () => {
    const failures = watchLog();
    const save = savingWith(async () => ({ status: "failed", reason: "read-only" }));
    await expect(save(["altText:x"])).resolves.toBe(true);
    await expect(save(["altText:x", "altText:y"])).resolves.toBe(true);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("siteCheck.ignore.readOnly"));
    // Its file is protected: a site from a newer version, which an update opens, never gets here.
    expect(t("siteCheck.ignore.readOnly")).toContain("allow changes to its file");
    expect(failures).not.toHaveBeenCalled();
  });

  it.each(["no-site", "stale-session"] as const)(
    "says and logs nothing, and puts nothing back, when the window's site has gone (%s)",
    async (reason) => {
      const failures = watchLog();
      const save = savingWith(async () => ({ status: "failed", reason }));
      await expect(save(["altText:x"])).resolves.toBe(true);
      expect(toast.error).not.toHaveBeenCalled();
      expect(failures).not.toHaveBeenCalled();
    },
  );

  it("says the list is back as it was when Site Check has put it back", () => {
    ignoredMemory(fakePreloadApi()).putBack();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("siteCheck.ignore.failed"));
  });
});

describe("a Site Check guide's page (#2077)", () => {
  /** The area registered over `openGuide`, and the guide opener it gives the panel. */
  function openGuideWith(openGuide: () => Promise<boolean>, putBack = () => undefined) {
    const api = fakePreloadApi({ app: { openGuide } });
    const services = new Map<unknown, unknown>([
      [siteCheckArea.provides?.[0]?.service, { initial: [], save: async () => true, putBack }],
    ]);
    siteCheckArea.register({
      api,
      windowDialogs: { register: () => () => undefined },
      use: (service: unknown) => services.get(service) ?? {},
    } as unknown as WindowContext);
    const options = panel.options as Parameters<typeof registerSiteCheckPanel>[1] | undefined;
    if (options === undefined) throw new Error("no panel");
    return options;
  }

  it("says so when the page didn't open, or opening it failed, and logs each", async () => {
    const failures = watchLog();
    openGuideWith(async () => false).openGuide("businessProfile");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(t("siteCheck.guide.failed")));
    openGuideWith(() => Promise.reject(new Error("IPC down"))).openGuide("businessProfile");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(failures.mock.calls).toEqual([
      ["siteCheck.guide", "AnsweredFalse not-opened"],
      ["siteCheck.guide", "Error"],
    ]);
  });

  it("gives the panel the notice for a list put back", () => {
    const putBack = vi.fn();
    openGuideWith(async () => true, putBack).onIgnoredPutBack?.();
    expect(putBack).toHaveBeenCalledOnce();
  });
});
