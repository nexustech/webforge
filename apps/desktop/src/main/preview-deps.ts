import type { SiteSnapshot } from "@webforge/model";
import type { PreviewJob, PreviewOutcome } from "../shared/export-worker-protocol.js";
import type { PreviewPage } from "../shared/ipc/preview.js";
import type { PreviewBuilder } from "./preview-builder.js";
import type { PreviewServer } from "./preview-server.js";
import type { SessionSite } from "./project-session.js";

// What the open site's preview and its parts (#2511) share: what they reach outside the preview,
// and a page's address. The parts take only this, never each other: `createPreview` wires them.

/** The open site as a preview of one opening of it reaches it (R6, #663): its Media. */
type PreviewSite = Pick<SessionSite, "staleReason" | "readMedia">;

/** What the preview reaches outside this module; injected, so tests need no Electron or network. */
export type PreviewDeps = {
  /** A new preview server, not yet listening. */
  readonly startServer: () => PreviewServer;
  /**
   * A new preview builder, reading the site's Media with `readMedia` and telling `onBuilt` each
   * build's outcome.
   */
  readonly startBuilder: (
    onBuilt: (outcome: PreviewOutcome) => void,
    readMedia: PreviewSite["readMedia"],
  ) => PreviewBuilder;
  /** The open site for a call from a renderer loaded for opening `sessionId` (R6). */
  readonly site: (sessionId: string) => PreviewSite;
  /** The build job for `snapshot`: its fonts read and checked here, as an export's (2.2). */
  readonly jobFor: (snapshot: SiteSnapshot) => Promise<PreviewJob>;
  /** Opens `url`, the preview's own address, in the default browser; whether it could. */
  readonly openInBrowser: (url: string) => Promise<boolean>;
  /** This computer's address on its local network, for a phone; none when it isn't on one. */
  readonly networkAddress: () => string | undefined;
  /**
   * Whether `address` is still one of this computer's: the phone's listener stops once it isn't.
   */
  readonly hasAddress: (address: string) => boolean;
  /** Tells the window the phone's listener stopped by itself: unused, or its network gone (S9). */
  readonly phoneStopped: () => void;
  /** How long a page has to be built and drawn (5.22); {@link RENDER_MS} unless a test says. */
  readonly renderMs?: number | undefined;
};

/** How long a page has to be built and drawn as a picture or a PDF, all told (5.22). */
export const RENDER_MS = 180_000;

/** `page`'s address under the server's base, each part of its path encoded. */
export const pageUrl = (host: string, port: number, base: string, page: PreviewPage) =>
  `http://${host}:${port}${base}${page.split("/").map(encodeURIComponent).join("/")}`;

/** A failure's code for the log, never its message: that can hold the site's content. */
export const codeOf = (error: unknown) =>
  error instanceof Error && "code" in error ? String(error.code) : "unknown";
