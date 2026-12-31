import { pluralRefusal } from "@webforge/i18n";
import { createSite, type SiteDoc } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setFailureLog } from "../log.js";
import { gateOnSiteCheck, runWithProgress } from "./build-flow.js";

const toast = vi.hoisted(() => ({
  loading: vi.fn((_title: string, _options?: object) => "progress"),
  error: vi.fn(),
}));
vi.mock("@webforge/editor-ui", () => ({ toast, QUIET_ACTION_TOAST: "toast-quiet-action" }));

beforeEach(() => vi.clearAllMocks());

const bakery = (): SiteDoc =>
  createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "Not found" });

describe("gateOnSiteCheck (#668)", () => {
  it("lets a site through in a mode where nothing is Must fix, and stops it in a stricter one", () => {
    const showSiteCheck = vi.fn();
    const gate = {
      blocked: (count: number) => pluralRefusal("siteCheck.publishBlocked", count),
      showSiteCheck,
      allowListConfirmed: true,
      catalogue: CATALOGUE,
    };

    // A new site has no web address: fine to export, a Must fix to publish (X5, ADR 0016).
    expect(gateOnSiteCheck(bakery(), "export", gate)).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(showSiteCheck).not.toHaveBeenCalled();

    expect(gateOnSiteCheck(bakery(), "publish", gate)).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/^[1-9]\d* things? must be fixed before publishing/),
    );
    expect(showSiteCheck).toHaveBeenCalledOnce();
  });

  it("lets a script reach an address Settings allow once confirmed, never before (#649)", () => {
    const site = bakery();
    const allowed: SiteDoc = {
      ...site,
      code: { ...site.code, js: 'fetch("https://api.example.com/hours");' },
      settings: { ...site.settings, allowedExternalUrls: ["https://api.example.com/"] },
    };
    const gate = {
      blocked: (count: number) => pluralRefusal("siteCheck.exportBlocked", count),
      showSiteCheck: vi.fn(),
      catalogue: CATALOGUE,
    };

    expect(gateOnSiteCheck(allowed, "export", { ...gate, allowListConfirmed: true })).toBe(true);
    expect(gateOnSiteCheck(allowed, "export", { ...gate, allowListConfirmed: false })).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      "1 thing must be fixed before exporting: fix it in Site Check, then export.",
    );
  });

  it("checks with the catalogue it's given: the site's own components too (#2158)", () => {
    const own = CATALOGUE.CustomCode;
    if (own === undefined) throw new Error("No Custom Code");
    const site = bakery();
    site.pages[site.homePageId]?.doc.content.push({
      type: "OwnWidget",
      props: { id: "w", code: '<script src="https://cdn.example.com/widget.js"></script>' },
    });
    const gate = {
      blocked: (count: number) => pluralRefusal("siteCheck.exportBlocked", count),
      showSiteCheck: vi.fn(),
      allowListConfirmed: false,
    };

    // Drawn as Custom Code is, its address outside the site stops the export.
    expect(gateOnSiteCheck(site, "export", { ...gate, catalogue: CATALOGUE })).toBe(true);
    const catalogue = { ...CATALOGUE, OwnWidget: own };
    expect(gateOnSiteCheck(site, "export", { ...gate, catalogue })).toBe(false);
  });
});

/** The work's own controls: its stages told as they come, and when it answers. */
function work<Result>() {
  let report: ((stage: string) => void) | undefined;
  let answer: ((result: Result) => void) | undefined;
  let fail: ((error: unknown) => void) | undefined;
  const run = vi.fn(
    (onProgress: (stage: string) => void) =>
      new Promise<Result>((resolve, reject) => {
        report = onProgress;
        answer = resolve;
        fail = reject;
      }),
  );
  return {
    run,
    stage: (stage: string) => report?.(stage),
    answer: (result: Result) => answer?.(result),
    fail: (error: unknown) => fail?.(error),
  };
}

const options = <Result>(running: ReturnType<typeof work<Result>>, failed: Result) => ({
  working: "Working…",
  describe: (stage: string) => `At ${stage}`,
  cancelLabel: "Cancel",
  cancelling: "Stopping…",
  cancel: vi.fn(async () => null),
  run: running.run,
  failed,
  failureKey: "build",
});

describe("runWithProgress (#668)", () => {
  it("shows each stage in one toast, and gives back the outcome with the toast's id", async () => {
    const running = work<string>();
    const outcome = runWithProgress(options(running, "failed"));

    running.stage("images");
    running.answer("done");

    await expect(outcome).resolves.toEqual({ result: "done", progress: "progress" });
    // Its Cancel quiet: the toast's only button (#1014).
    expect(toast.loading).toHaveBeenNthCalledWith(1, "Working…", {
      action: expect.anything(),
      className: "toast-quiet-action",
    });
    expect(toast.loading).toHaveBeenNthCalledWith(2, "Working…", {
      id: "progress",
      description: "At images",
      action: expect.anything(),
    });
  });

  it("says it's stopping once cancelled, and later stages leave the toast be", async () => {
    const running = work<string>();
    const given = options(running, "failed");
    const outcome = runWithProgress(given);
    const [, first] = toast.loading.mock.calls[0] ?? [];
    const button = (first as { action: { onClick(event: { preventDefault(): void }): void } })
      .action;
    const preventDefault = vi.fn();

    button.onClick({ preventDefault });
    running.stage("pages");
    running.answer("cancelled");

    await expect(outcome).resolves.toMatchObject({ result: "cancelled" });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(given.cancel).toHaveBeenCalledOnce();
    expect(toast.loading).toHaveBeenLastCalledWith("Stopping…", {
      id: "progress",
      description: null,
      action: null,
    });
  });

  /** Presses Cancel in the last toast that has one. */
  const pressCancel = () => {
    const shown = toast.loading.mock.calls
      .map(([, given]) => (given as { action?: { onClick(event: object): void } | null }).action)
      .findLast((action) => action != null);
    shown?.onClick({ preventDefault: () => undefined });
  };

  it("says a cancel failed, and goes back to the work with its Cancel (#3138)", async () => {
    const logged = vi.fn(async () => undefined);
    setFailureLog(logged);
    const running = work<string>();
    const cancel = vi.fn(async () => null).mockRejectedValueOnce(new Error("IPC failed"));
    const outcome = runWithProgress({ ...options(running, "failed"), cancel });

    running.stage("images");
    pressCancel();
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "Webforge couldn't cancel that, so it's still going. Try Cancel again.",
      ),
    );
    expect(toast.loading).toHaveBeenLastCalledWith("Working…", {
      id: "progress",
      description: "At images",
      action: expect.objectContaining({ label: "Cancel" }),
    });
    expect(logged).toHaveBeenCalledWith("build.cancel", "Error");
    // Its progress shows again, and Cancel can be tried again.
    running.stage("pages");
    expect(toast.loading).toHaveBeenLastCalledWith(
      "Working…",
      expect.objectContaining({ description: "At pages" }),
    );
    pressCancel();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(toast.loading).toHaveBeenLastCalledWith("Stopping…", expect.anything());
    running.answer("cancelled");
    await outcome;
    setFailureLog(undefined);
  });

  it("says nothing of a cancel that fails once the work has ended, or is past stopping (#3138)", async () => {
    setFailureLog(async () => undefined);
    for (const ended of [true, false]) {
      vi.clearAllMocks();
      const running = work<string>();
      let refuse: (error: Error) => void = () => undefined;
      const outcome = runWithProgress({
        ...options(running, "failed"),
        cancel: () => new Promise((_, reject) => (refuse = reject)),
        pastCancel: (stage) => stage === "checking",
      });
      running.stage("pages");
      pressCancel();
      if (ended) {
        running.answer("done");
        await outcome;
      } else running.stage("checking");
      const before = toast.loading.mock.calls.length;
      refuse(new Error("IPC failed"));
      await new Promise((settled) => setTimeout(settled, 0));

      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.loading).toHaveBeenCalledTimes(ended ? before : before + 1);
      if (!ended) {
        expect(toast.loading).toHaveBeenLastCalledWith("Working…", {
          id: "progress",
          description: "At checking",
          action: null,
        });
        running.answer("done");
        await outcome;
      }
    }
    setFailureLog(undefined);
  });

  it("with a delay, shows the toast only once the work has gone on that long (#1745)", async () => {
    vi.useFakeTimers();
    try {
      const running = work<string>();
      const outcome = runWithProgress({ ...options(running, "failed"), after: 1000 });

      running.stage("images");
      expect(toast.loading).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      // With the stage reached so far, under an id the caller can replace.
      expect(toast.loading).toHaveBeenCalledExactlyOnceWith("Working…", {
        id: expect.stringMatching(/^progress-\d+$/),
        action: expect.anything(),
        className: "toast-quiet-action",
        description: "At images",
      });
      running.answer("done");
      const { progress } = await outcome;
      expect(String(progress)).toMatch(/^progress-\d+$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("with a delay, shows nothing for work that ends sooner", async () => {
    vi.useFakeTimers();
    try {
      const running = work<string>();
      const outcome = runWithProgress({ ...options(running, "failed"), after: 1000 });

      running.stage("images");
      running.answer("done");
      await outcome;
      vi.advanceTimersByTime(1000);

      expect(toast.loading).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the failed outcome when the work throws, logged by its code only", async () => {
    const logged = vi.fn(async () => undefined);
    setFailureLog(logged);
    const running = work<string>();
    const outcome = runWithProgress(options(running, "failed"));

    running.fail(Object.assign(new Error("C:\\Users\\rosa\\site"), { code: "EIO" }));

    await expect(outcome).resolves.toMatchObject({ result: "failed" });
    expect(logged).toHaveBeenCalledWith("build", "Error EIO");
    setFailureLog(undefined);
  });
});
