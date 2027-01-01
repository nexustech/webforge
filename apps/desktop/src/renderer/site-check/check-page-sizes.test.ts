import { createSite, type SiteCodePiece, type SiteDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportProgress, PageSizesResult, SiteApi } from "../../shared/ipc/site.js";
import { setFailureLog } from "../log.js";
import { checkPageSizes } from "./check-page-sizes.js";

const toast = vi.hoisted(() => ({
  loading: vi.fn((..._args: unknown[]) => "progress"),
  error: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("@webforge/editor-ui", () => ({ toast, QUIET_ACTION_TOAST: "toast-quiet-action" }));

beforeEach(() => {
  vi.clearAllMocks();
  setFailureLog(async () => null);
});

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const SIZES = { pages: [], leftOut: { untrusted: false, other: false } };

const CODE: SiteCodePiece = { kind: "code", part: "js", text: "skim()" };
const ADDRESSES: SiteCodePiece = { kind: "allowList", text: "https://cdn.example.com/" };

function flowOf(answer: () => Promise<PageSizesResult>) {
  const site: SiteDoc = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  let tell: ((operationId: string, progress: ExportProgress) => void) | undefined;
  const order: string[] = [];
  const flow = {
    flushCanvas: vi.fn(() => {
      order.push("flush");
    }),
    site: () => {
      order.push("site");
      return site;
    },
    library: () => siteLibrary,
    api: {
      pageSizes: vi.fn<SiteApi["pageSizes"]>(async (_session, _content, operationId) => {
        tell?.(operationId, { stage: "pages", done: 0, total: 2 });
        // An export's progress isn't this one's.
        tell?.("1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f", { stage: "styles" });
        tell?.(operationId, { stage: "writing" });
        return answer();
      }),
      cancelExport: vi.fn<SiteApi["cancelExport"]>(async () => null),
      onExportProgress: vi.fn<SiteApi["onExportProgress"]>((listener) => {
        tell = listener;
        return () => {
          tell = undefined;
        };
      }),
    },
    sessionId: () => SESSION,
    codeTrust: {
      writtenTrusted: vi.fn(async () => {
        await Promise.resolve();
        order.push("trusted");
      }),
      untrustedPieces: vi.fn(
        async (_site: SiteDoc): Promise<readonly SiteCodePiece[] | undefined> => [CODE, ADDRESSES],
      ),
    },
    measured: vi.fn(),
  };
  return { flow, site, order };
}

describe("Check Page Sizes (#2286)", () => {
  it("builds what the person sees, its progress shown, and keeps the sizes", async () => {
    const { flow, site, order } = flowOf(async () => ({ status: "measured", sizes: SIZES }));
    await checkPageSizes(flow);
    expect(order).toEqual(["flush", "trusted", "site"]);
    expect(flow.api.pageSizes.mock.calls[0]?.[0]).toBe(SESSION);
    expect(flow.api.pageSizes.mock.calls[0]?.[1].snapshot.name).toBe("Bakery");
    expect(toast.loading.mock.calls[0]?.[0]).toBe("Checking page sizes…");
    expect(JSON.stringify(toast.loading.mock.calls)).toContain("page 1 of 2");
    expect(JSON.stringify(toast.loading.mock.calls)).not.toContain("styles");
    // Nothing is written.
    expect(toast.loading.mock.calls.at(-1)).toEqual(toast.loading.mock.calls[1]);
    expect(flow.measured).toHaveBeenCalledExactlyOnceWith({
      sizes: SIZES,
      site,
      codeLeftOut: [CODE],
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
    });
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps the code left out as it was for the build, whatever is trusted while it runs", async () => {
    const { flow } = flowOf(async () => {
      flow.codeTrust.untrustedPieces.mockResolvedValue([]);
      return { status: "measured", sizes: SIZES };
    });
    await checkPageSizes(flow);
    expect(flow.measured.mock.calls[0]?.[0].codeLeftOut).toEqual([CODE]);
  });

  it("keeps the sizes from before when it's cancelled", async () => {
    const { flow } = flowOf(async () => ({ status: "canceled" }));
    await checkPageSizes(flow);
    expect(flow.measured).not.toHaveBeenCalled();
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each<[Extract<PageSizesResult, { status: "failed" }>, string]>([
    [{ status: "failed", reason: "build-failed" }, "Something went wrong preparing your site"],
    [
      { status: "failed", reason: "not-drawn", item: "Price card", page: "About" },
      "Webforge couldn't draw “Price card” on the page “About” just now, so page sizes weren't checked.",
    ],
    [{ status: "failed", reason: "reserved-name", page: "Aux" }, "the name of the page “Aux”"],
    [{ status: "failed", reason: "unreadable-image", image: "gone" }, "larger than 50 megapixels"],
    [{ status: "failed", reason: "image-too-tall", image: "gone" }, "up to 16,383 pixels tall"],
  ])("says why it failed, and keeps the sizes from before: %o", async (failure, words) => {
    const { flow } = flowOf(async () => failure);
    await checkPageSizes(flow);
    expect(flow.measured).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(words));
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
  });

  it("says so when the call itself fails", async () => {
    const { flow } = flowOf(() => Promise.reject(new Error("IPC failed")));
    await checkPageSizes(flow);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("Something went wrong preparing your site"),
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
  });
});
