import { networkInterfaces } from "node:os";
import type { SiteSnapshot } from "@webforge/model";
import type { WebContents } from "electron";
import { type PreviewPage, previewEvents } from "../../shared/ipc/preview.js";
import { publishEvents } from "../../shared/ipc/publish.js";
import { type SiteContent, siteEvents } from "../../shared/ipc/site.js";
import { SITE_PICTURE } from "../../shared/site-picture.js";
import type { AppElectron } from "../app-parts.js";
import { type CodeTrust, withTrustedCode } from "../code-trust.js";
import type { ComponentDrawing } from "../component-view/component-drawing.js";
import type { DrawForBuild } from "../component-view/site-drawings.js";
import type { NativeDialogs } from "../dialogs.js";
import { netlifyApiFor } from "../e2e-netlify.js";
import { createExportFeature } from "../export/export-feature.js";
import { firstUse } from "../first-use.js";
import type { RequestFlush } from "../flush-on-close.js";
import { hasAddress, phoneAddressFor } from "../network-address.js";
import type { PageCapture } from "../preview/page-capture.js";
import { createPreviewBuilder } from "../preview/preview-builder.js";
import { NotDrawnError } from "../preview/preview-deps.js";
import {
  createPreview,
  type Preview,
  previewFeature,
  writePageFile,
} from "../preview/preview-ipc.js";
import { createPreviewServer } from "../preview/preview-server.js";
import type { ProjectSession } from "../project-session.js";
import { netlifyFeature } from "../publish/netlify-ipc.js";
import { publishDestinationsFeature } from "../publish/publish-destinations-ipc.js";
import { createKeyFiles, publishCallsFeature, testSignIn } from "../publish/publish-ipc.js";
import { publishRunFeature } from "../publish/publish-run.js";
import { createPublishSecrets } from "../publish/publish-secrets.js";
import type { PublishStage } from "../publish/publish-stage.js";
import { createUnsettledPublishes } from "../publish/unsettled-publishes.js";
import { sendEvent } from "../send-event.js";
import type { WorkerProcess } from "../worker-process.js";
import type { SiteFonts } from "./site-fonts.js";

/** What the site's output works with: its preview, its export and its publishing (#985). */
export type SiteOutputDeps = {
  readonly session: ProjectSession;
  readonly codeTrust: Pick<CodeTrust, "trusted">;
  readonly fonts: Pick<SiteFonts, "fontsOf" | "previewFontsOf">;
  readonly dialogs: Pick<NativeDialogs, "export" | "publish" | "preview">;
  /** The keychain's store, for publish destinations' sign-ins only (#666, S2, S38). */
  readonly credentials: Parameters<typeof createPublishSecrets>[0];
  /** A worker of the export's script, whose crash becomes a local report (R3). */
  readonly forkWorker: (serviceName: string) => WorkerProcess;
  /**
   * Electron's `shell`, whose methods are looked up as they're called (the E2E tests replace them),
   * its windows and sessions, which draw a page as a picture or a PDF (5.22), and its `app`, whose
   * own data has the publishes nobody heard the end of (#3178).
   */
  readonly electron: Pick<AppElectron, "app" | "shell" | "BrowserWindow" | "session">;
  readonly packaged: boolean;
  /**
   * The editor's window, told of a preview's phone, and of how far exports, publishes and pages being
   * saved have come.
   */
  readonly mainWindow: () => { readonly webContents: Pick<WebContents, "send"> } | undefined;
  /** How many of Webforge's own versions each site keeps: the person's choice (P3). */
  readonly versionsKept: () => number;
  /** The renderer saves its last changes (`app:flush`). */
  readonly flush: RequestFlush;
  /** Whether a publish would be left unfinished by closing now (#3178, #3233). */
  readonly publishStage: PublishStage;
  /** Draws one of the site's own components in the hidden view, if its code is trusted (C3). */
  readonly drawOwn: ComponentDrawing["draw"];
};

/**
 * The site's output (#985): its preview, its export, and publishing it, each a feature of the app.
 * Every build gets only the code the open site's owner trusts (#649).
 */
export function siteOutput(deps: SiteOutputDeps) {
  const { session, fonts, mainWindow } = deps;
  const trustedOnly = (snapshot: SiteSnapshot) =>
    withTrustedCode(snapshot, session.projectId(), deps.codeTrust);
  // The site's own components are drawn here, before a build's worker starts on it (C5, #2163).
  const drawOwn: DrawForBuild = async (site, sources, options) => {
    if (Object.keys(site.components ?? {}).length === 0) return { status: "drawn" };
    // Read once: another site opened since is no site of this build's.
    const projectId = session.projectId();
    const { drawOwnComponents } = await import("../component-view/site-drawings.js");
    return drawOwnComponents(site, sources, {
      ...options,
      draw: async (component, props, how) =>
        projectId === undefined || session.projectId() !== projectId
          ? { status: "failed", reason: "no-site" }
          : deps.drawOwn(projectId, component, props, how),
    });
  };
  // Its builds in a worker of their own while a preview is open, so an export never waits behind
  // one; opened in the default browser, which the site's scripts run in, never in an Electron window.
  const preview = createPreview({
    startServer: createPreviewServer,
    // A preview's builds read the Media of the opening it was started for (#663).
    startBuilder: (onBuilt, readMedia, onProgress) =>
      createPreviewBuilder(() => deps.forkWorker("Webforge preview"), {
        readMedia,
        onBuilt,
        onProgress,
      }),
    site: (sessionId) => session.forSession(sessionId),
    jobFor: async (sent, sources, options) => {
      const trusted = await trustedOnly(sent);
      const drawn = await drawOwn(trusted, sources, options);
      if (drawn.status === "not-drawn") throw new NotDrawnError(drawn.problem);
      // None once it's stopped, when nothing is made of the job.
      const drawings = drawn.status === "drawn" ? drawn.drawings : {};
      const snapshot = { ...trusted, drawings };
      return { type: "preview", snapshot, ...(await fonts.previewFontsOf(snapshot.theme)) };
    },
    // Only the preview's own address, which this process makes: never one from the renderer.
    openInBrowser: async (url) => {
      try {
        await deps.electron.shell.openExternal(url);
        return true;
      } catch {
        return false;
      }
    },
    networkAddress: phoneAddressFor(deps.packaged),
    hasAddress: (address) => hasAddress(networkInterfaces(), address),
    phoneStopped: () => sendEvent(mainWindow(), previewEvents.phoneStopped),
  });
  // The export, whose runner Publish shares (ADR 0018 §1).
  const exported = createExportFeature({
    dialogs: deps.dialogs.export,
    startWorker: () => deps.forkWorker("Webforge export"),
    fontsOf: fonts.fontsOf,
    snapshotFor: trustedOnly,
    drawOwn,
    sendProgress: (operationId, progress) =>
      sendEvent(mainWindow(), siteEvents.exportProgress, operationId, progress),
    // The site each export call is for (#663): its Media and its export choices.
    site: (sessionId) => session.forSession(sessionId),
    shell: deps.electron.shell,
  });
  // Publish passwords, keys and tokens (#666, 4.4a), in the keychain: never in a site file.
  const secrets = createPublishSecrets(deps.credentials);
  // The key files the person chose (4.3), by handle: Test connection and saving read them.
  const keys = createKeyFiles();
  // Pages drawn as pictures or PDFs (5.22), and versions' pictures (#1561), once the first is.
  // Loaded when first used: main never needs it to start (#892).
  const capture = firstUse(async () => {
    const { createPageCapture, electronCaptureWindows } = await import(
      "../preview/page-capture.js"
    );
    return createPageCapture(electronCaptureWindows(deps.electron));
  });
  const drawPage: PageCapture = async (url, width, kind, signal) =>
    (await capture.get())(url, width, kind, signal);
  const clientId = import.meta.env.MAIN_VITE_NETLIFY_CLIENT_ID;
  return {
    export: exported,
    // A page saved as a picture or a PDF (5.22), drawn from a build of its own.
    preview: previewFeature({
      preview,
      saves: {
        chooseFile: deps.dialogs.preview.choosePageFileToSave,
        capture: drawPage,
        write: writePageFile,
      },
      sendSaveProgress: (operationId, progress) =>
        sendEvent(mainWindow(), previewEvents.savePageProgress, operationId, progress),
    }),
    // A version's picture (#1561), and a site's in the Recent list (#2129).
    pictureOf: picturesWith(preview, drawPage),
    // The open site's publish destinations (4.4a): the list in its file, sign-ins in the keychain.
    destinations: publishDestinationsFeature({
      site: (sessionId) => session.site(sessionId),
      secrets,
      keys,
      test: testSignIn,
    }),
    // Publish (4.5): read, gated, built and sent in the export worker, then saved as a version.
    publish: publishRunFeature({
      site: (sessionId) => ({
        ...session.forSession(sessionId),
        withStore: session.site(sessionId).withStore,
      }),
      secrets,
      trusted: (projectId) => deps.codeTrust.trusted(projectId),
      fontsOf: fonts.fontsOf,
      drawOwn,
      runner: exported.runner,
      sendProgress: (operationId, progress) =>
        sendEvent(mainWindow(), publishEvents.progress, operationId, progress),
      sendSettled: (operationId, settled) =>
        sendEvent(mainWindow(), publishEvents.settled, operationId, settled),
      unsettled: createUnsettledPublishes({ dir: deps.electron.app.getPath("userData") }),
      stage: deps.publishStage,
      versionsKept: deps.versionsKept,
      flush: deps.flush,
      // So Clean up keeps what a publish under way reaches (4.6).
      holdManifest: (manifest) => session.holdManifest(manifest),
      openExternal: (url) => deps.electron.shell.openExternal(url),
      // Netlify's own API, or the E2E tests' mock in an unpackaged app (#70).
      netlifyApi: netlifyApiFor(deps.packaged),
    }),
    // File-transfer destinations' tests and key files (4.3).
    publishCalls: publishCallsFeature({ parts: deps.dialogs.publish, keys }),
    // Netlify sign-in for publish destinations (4.2): the OAuth client ID is a build setting,
    // empty until Webforge's Netlify app is registered, when only a pasted token works.
    netlify: netlifyFeature({
      clientId,
      calls: async () => {
        const [{ createNetlifySignIns }, { netlifyCalls }] = await Promise.all([
          import("../publish/netlify-auth.js"),
          import("../publish/netlify-calls.js"),
        ]);
        return netlifyCalls({
          signIns: createNetlifySignIns({
            clientId,
            // The E2E tests' stand-in for Netlify, in an app run from its build folder only.
            apiBase: netlifyApiFor(deps.packaged),
            openExternal: (url) => deps.electron.shell.openExternal(url),
          }),
          site: (sessionId) => session.site(sessionId),
          secrets,
        });
      },
    }),
  };
}

/**
 * A page's picture (#1561, #2129): drawn off screen from a build for a picture alone (`forPicture`,
 * the pipeline's `PictureOnly`), as a page saved as a picture is, and the top of it kept as a
 * site's picture is (`SITE_PICTURE`). An aborted `signal` gives it up (`Preview.render`).
 */
export function picturesWith(preview: Pick<Preview, "render">, drawPage: PageCapture) {
  return async (
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    signal?: AbortSignal,
  ): Promise<Uint8Array | undefined> =>
    (
      await preview.render(
        sessionId,
        site,
        page,
        (url, drawing) => drawPage(url, SITE_PICTURE.width, "thumbnail", drawing),
        { signal, forPicture: true },
      )
    ).drawn?.data;
}
