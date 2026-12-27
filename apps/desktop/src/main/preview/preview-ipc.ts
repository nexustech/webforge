import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  type PhoneAddress,
  PREVIEW_OPEN_WAIT_MS,
  type PreviewPage,
  previewChannels,
  type SavePageProgress,
  type SavePageResult,
  type VersionPreviewResult,
} from "../../shared/ipc/preview.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import type { AppFeature } from "../app-feature.js";
import { failedRunResult } from "../failed-run.js";
import { registerDomain } from "../ipc.js";
import { log, logFailure } from "../log.js";
import { createOperations } from "../operations.js";
import { recordUsage } from "../usage/usage.js";
import type { CaptureKind, PageCapture } from "./page-capture.js";
import { isCurrent, type PreviewDeps, pageUrl } from "./preview-deps.js";
import {
  buildOnce,
  createDrawing,
  type Drawn,
  type DrawPage,
  type RenderOptions,
} from "./preview-drawing.js";
import { createOpening } from "./preview-opening.js";
import { createAddressWatch } from "./preview-phone.js";
import { VERSION_PATH } from "./preview-server.js";
import { createOpenedWaiters } from "./preview-waiting.js";

export type { PreviewDeps } from "./preview-deps.js";

/**
 * The open site's preview (3.2): started by the first open, stopped when the site closes. Each
 * call that sends the site names the opening it is for (`sessionId`, #663).
 */
export type Preview = {
  open(sessionId: string, site: SiteContent, page: PreviewPage): Promise<"opened" | "failed">;
  /**
   * The address of the page the next `open` for `sessionId` opens in the browser (#1255): asked
   * before the Preview command runs, so the open it starts is the one told. `null` if that open
   * fails, or none comes within `timeoutMs`.
   */
  nextOpened(sessionId: string, timeoutMs?: number): Promise<string | null>;
  /** Tells those waiting for `sessionId`'s next address that no open follows: `null`, at once. */
  cancelNext(sessionId: string): void;
  /**
   * Opens a version's site (Version History's Preview, 4.6) at `page` in the default browser, as
   * it was: built once, by a builder of its own so the editor's builds never drop it, and served
   * apart from the live preview, which never changes it. A failure names what to fix, if its build
   * did (#2882).
   */
  openVersion(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
  ): Promise<VersionPreviewResult>;
  update(sessionId: string, site: SiteContent): Promise<void>;
  show(page: PreviewPage): void;
  phone(sessionId: string, site: SiteContent, page: PreviewPage): Promise<PhoneAddress>;
  /** Stops the phone's listener only (Stop Phone Preview); the desktop preview goes on. */
  stopPhone(): Promise<void>;
  /**
   * Draws `page` of `site` as it is now with `draw`, given the page's address (5.22): built once,
   * by a builder of its own, as a version is, and served apart from the live preview while it's
   * drawn. Not `drawn` when it couldn't be built or served, with the `problem` that stopped it when
   * it names what to fix (#2859); one drawing at a time. A `signal`
   * aborted gives it up: before its turn, nothing is built; while it builds, its builder closes;
   * while it's drawn, the signal `draw` was given aborts, as it does when its time is over.
   * `onProgress` is told each step of the build, for a person waiting on it (#2909). `forPicture`
   * builds the page alone, its images as Media keeps them (#2129, the pipeline's
   * `PictureOnly`): for a site's or a version's picture, never a page saved as a picture or a PDF.
   */
  render<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: DrawPage<T>,
    options?: RenderOptions,
  ): Promise<Drawn<T>>;
  /** Stops the server and the builder: the site closed, or the app quits. */
  close(): Promise<void>;
};

/** A version's preview that didn't open, for nothing the person can fix. */
const NOT_OPENED: VersionPreviewResult = { status: "failed", reason: "not-opened" };

/**
 * The open site's preview (3.2, F-PV-1). The first `open` or `phone` starts a server and a build
 * worker; each later change of the site replaces the job to build. It is built only while a browser
 * shows the preview (or waits for its first page): the latest site then, once, whatever edits came
 * before, so an editor nobody previews spends nothing on builds. The server listens on this
 * computer only until a phone is asked for. Failures are logged by code, never with site content.
 *
 * A preview is of one opening of the site (#663): its builds read that opening's Media only. A call
 * for an opening a hand-off has replaced changes nothing: the window reloads with the new site.
 *
 * It's made of four parts, each over its own state (#2511), which only this wires together: the
 * opening (its server, builder and the site to build), who waits for the next address opened, the
 * phone's address check (S9), and building once and drawing (4.6, 5.22).
 */
export function createPreview(deps: PreviewDeps): Preview {
  const waiters = createOpenedWaiters();
  const address = createAddressWatch(deps);
  const opening = createOpening(deps, {
    // The phone's check stops first, before the builder and the server.
    stopping: address.stop,
    phoneStopped: () => {
      address.stop();
      deps.phoneStopped();
    },
  });
  const current = (sessionId: string) => isCurrent(deps, sessionId);
  const drawing = createDrawing(deps, {
    running: opening.running,
    start: opening.start,
    stop: opening.stop,
  });

  return {
    async open(sessionId, site, page) {
      if (!current(sessionId)) return waiters.opened(sessionId, null);
      try {
        if (opening.running()?.sessionId !== sessionId) await opening.stop();
        await opening.take(sessionId, site);
        const listening = await opening.listen(sessionId, "local");
        if (listening === undefined) return waiters.opened(sessionId, null);
        const url = pageUrl("127.0.0.1", listening.port, listening.base, page);
        return waiters.opened(sessionId, (await deps.openInBrowser(url)) ? url : null);
      } catch (error) {
        logFailure("Webforge could not start the preview", error);
        return waiters.opened(sessionId, null);
      }
    },
    cancelNext(sessionId) {
      waiters.opened(sessionId, null);
    },
    nextOpened(sessionId, timeoutMs = PREVIEW_OPEN_WAIT_MS) {
      return waiters.next(sessionId, timeoutMs);
    },
    async openVersion(sessionId, site, page) {
      if (!current(sessionId)) return NOT_OPENED;
      try {
        if (opening.running()?.sessionId !== sessionId) await opening.stop();
        const started = await opening.start(sessionId);
        started.shown = true;
        const { server } = started;
        const built = await buildOnce(deps, sessionId, site, started.stopped, {
          goesOn: true,
        });
        if (built?.type !== "previewed") {
          log.error("Webforge could not build a version's preview", {
            detail: built?.detail ?? "stopped",
          });
          return built?.problem === undefined ? NOT_OPENED : failedRunResult(built.problem);
        }
        // The site closed, or another opened, while it built: its server has stopped.
        if (opening.running()?.server !== server) return NOT_OPENED;
        server.showVersion(built);
        const port = await server.listen("local");
        const url = pageUrl("127.0.0.1", port, `${server.base}${VERSION_PATH}`, page);
        return (await deps.openInBrowser(url)) ? { status: "opened" } : NOT_OPENED;
      } catch (error) {
        logFailure("Webforge could not preview a version", error);
        return NOT_OPENED;
      }
    },
    async update(sessionId, site) {
      if (opening.running()?.sessionId !== sessionId || !current(sessionId)) return;
      await opening.take(sessionId, site);
    },
    show(page) {
      opening.running()?.server.show(page);
    },
    async phone(sessionId, site, page) {
      const host = deps.networkAddress();
      // No address to give: no network, or the site was replaced (the window reloads with it).
      if (host === undefined || !current(sessionId)) return { status: "offline" };
      // The last address's check stops first: it mustn't stop the listener started here.
      address.stop();
      if (opening.running()?.sessionId !== sessionId) await opening.stop();
      await opening.take(sessionId, site);
      const listening = await opening.listen(sessionId, "network", host);
      // Stopped while it started: a check for its address would outlive it (#2577).
      if (listening === undefined) return { status: "offline" };
      const { server, port, base } = listening;
      // Once the computer leaves that network, the phone's listener stops (S9).
      address.watch(host, server);
      return { status: "ready", url: pageUrl(host, port, base, page) };
    },
    async stopPhone() {
      address.stop();
      await opening.running()?.server.stop("network");
    },
    render: drawing.render,
    close: opening.stop,
  };
}

/**
 * Opens a preview with `open` and counts it in the usage summary (5.40): how long its build took,
 * with the site's pages and pictures, or that it failed.
 */
async function timedPreview<R>(
  on: "computer" | "phone",
  site: SiteContent,
  open: () => Promise<R>,
): Promise<R> {
  const began = performance.now();
  const result = await open();
  const failed =
    result === "failed" ||
    (typeof result === "object" &&
      result !== null &&
      "status" in result &&
      result.status === "failed");
  recordUsage(
    failed
      ? { kind: "previewFailed" }
      : {
          kind: "preview",
          on,
          ms: performance.now() - began,
          pages: site.snapshot.pages.length,
          // The images only: documents are `documents`.
          pictures: site.media.length,
        },
  );
  return result;
}

/** What saving a page as a picture or a PDF (5.22) reaches besides the preview. */
export type PageSaves = {
  /** Where to save page `name` as `kind`, as the person chooses; none when they cancel. */
  readonly chooseFile: (name: string, kind: CaptureKind) => Promise<string | undefined>;
  readonly capture: PageCapture;
  /** Writes `data` to `path`, replacing a file there: the dialog has asked first. */
  readonly write: (path: string, data: Uint8Array) => Promise<void>;
};

/** One page being saved (#2909): what cancels it, and who is told how far it has come. */
type PageSaving = {
  readonly signal: AbortSignal;
  readonly onProgress: (progress: SavePageProgress) => void;
};

/** Why a file couldn't be written, as the person is told it. */
function writeFailure(error: unknown): "not-allowed" | "disk-full" | "write" {
  const code = error instanceof Error && "code" in error ? String(error.code) : undefined;
  return code === "EACCES" || code === "EPERM" || code === "EROFS"
    ? "not-allowed"
    : code === "ENOSPC"
      ? "disk-full"
      : "write";
}

/**
 * Saves a page as a picture or a PDF (5.22): asks where first, so a cancel draws and writes
 * nothing; then draws the site as it is now and writes the file there, telling `onProgress` how far
 * it has come from the moment the file is chosen (#2909). Aborted by `signal` before the file is
 * written, it ends at once, `canceled`, and writes nothing. Failures are logged by code, never with
 * the page or the path.
 */
export async function savePage(
  preview: Pick<Preview, "render">,
  saves: PageSaves,
  sessionId: string,
  site: SiteContent,
  page: {
    readonly page: PreviewPage;
    readonly name: string;
    readonly width: number;
    readonly kind: CaptureKind;
  },
  { signal, onProgress }: PageSaving,
): Promise<SavePageResult> {
  const path = await saves.chooseFile(page.name, page.kind);
  if (path === undefined) return { status: "canceled" };
  onProgress({ stage: "starting" });
  const { drawn, problem } = await preview.render(
    sessionId,
    site,
    page.page,
    (url, drawing) => {
      onProgress({ stage: "drawing" });
      return saves.capture(url, page.width, page.kind, drawing);
    },
    { signal, onProgress },
  );
  // Cancelled, even as the drawing finished: nothing is written, and nothing went wrong.
  if (signal.aborted) return { status: "canceled" };
  if (problem !== undefined) return failedRunResult(problem);
  if (drawn === undefined) return { status: "failed", reason: "draw" };
  try {
    await saves.write(path, drawn.data);
  } catch (error) {
    const reason = writeFailure(error);
    log.error("Webforge could not save a page", { reason });
    return { status: "failed", reason };
  }
  return { status: "saved", fileName: basename(path), cut: drawn.cut };
}

/** Writes a saved page's file. */
export const writePageFile = (path: string, data: Uint8Array) => writeFile(path, data);

/** What the preview's feature works with (#2003). */
export type PreviewFeatureDeps = {
  readonly preview: Preview;
  readonly saves: PageSaves;
  /** Tells the window how far saving a page has come, by its operation (#2909). */
  readonly sendSaveProgress: (operationId: string, progress: SavePageProgress) => void;
};

/**
 * The preview as a feature (3.2, A12, #2003): its calls on the open site's preview, and its server
 * and worker stopped when the site closes, replaced by a hand-off or as Webforge quits.
 */
export function previewFeature(deps: PreviewFeatureDeps): AppFeature {
  const saving = createOperations();
  return {
    register(ipc, isTrustedSender) {
      const { preview, saves, sendSaveProgress } = deps;
      registerDomain(ipc, isTrustedSender, previewChannels, {
        open: (sessionId, site, page) =>
          timedPreview("computer", site, () => preview.open(sessionId, site, page)),
        nextOpened: (sessionId) => preview.nextOpened(sessionId),
        cancelNext: (sessionId) => {
          preview.cancelNext(sessionId);
        },
        openVersion: (sessionId, site, page) => preview.openVersion(sessionId, site, page),
        update: async (sessionId, site) => {
          await preview.update(sessionId, site);
        },
        show: (page) => {
          preview.show(page);
        },
        phone: (sessionId, site, page) =>
          timedPreview("phone", site, () => preview.phone(sessionId, site, page)),
        stopPhone: async () => {
          await preview.stopPhone();
        },
        savePage: (sessionId, site, page, operationId) =>
          saving.run<SavePageResult>(
            operationId,
            () => ({ status: "canceled" }),
            (signal) =>
              savePage(preview, saves, sessionId, site, page, {
                signal,
                onProgress: (progress) => sendSaveProgress(operationId, progress),
              }),
          ),
        cancelSavePage: (operationId) => {
          saving.cancel(operationId);
        },
      });
    },
    site: {
      closed: () => {
        void deps.preview.close();
      },
    },
  };
}
