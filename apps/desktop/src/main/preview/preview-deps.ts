import type { SiteSnapshot } from "@webforge/model";
import type { PreviewJob, PreviewOutcome } from "../../shared/export-worker-protocol.js";
import type { PreviewPage } from "../../shared/ipc/preview.js";
import type { BuildProgress } from "../../shared/ipc/site.js";
import type { NotDrawn } from "../../shared/what-to-fix.js";
import type { DrawOptions, OwnSources } from "../component-view/site-drawings.js";
import type { SessionSite } from "../session-site.js";
import type { PreviewBuilder } from "./preview-builder.js";
import type { PreviewServer } from "./preview-server.js";

// What the open site's preview and its parts (#2511) share: what they reach outside the preview,
// and a page's address. The parts take only this, never each other: `createPreview` wires them.

/** The open site as a preview of one opening of it reaches it (R6, #663): its Media. */
type PreviewSite = Pick<SessionSite, "staleReason" | "readMedia">;

/** What the preview reaches outside this module; injected, so tests need no Electron or network. */
export type PreviewDeps = {
  /** A new preview server, not yet listening. */
  readonly startServer: () => PreviewServer;
  /**
   * A new preview builder, reading the site's Media with `readMedia`, telling `onBuilt` each
   * build's outcome, and `onProgress` each step of a build whose job asks for them (#2909).
   */
  readonly startBuilder: (
    onBuilt: (outcome: PreviewOutcome) => void,
    readMedia: PreviewSite["readMedia"],
    onProgress?: (progress: BuildProgress) => void,
  ) => PreviewBuilder;
  /** The open site for a call from a renderer loaded for opening `sessionId` (R6). */
  readonly site: (sessionId: string) => PreviewSite;
  /**
   * The build job for `snapshot`: its fonts read and checked here, as an export's (2.2), and its own
   * components drawn from `sources` (C5, #2163), until `signal` gives that up. Rejects with a
   * {@link NotDrawnError} for one that couldn't be drawn just then, unless it `goesOn`.
   */
  readonly jobFor: (
    snapshot: SiteSnapshot,
    sources: OwnSources,
    options: Omit<DrawOptions, "draw">,
  ) => Promise<PreviewJob>;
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
  /**
   * How long drawing a page may take (5.22), its build apart unless it's a picture's (#2849); three
   * minutes unless a test says.
   */
  readonly renderMs?: number | undefined;
};

/** One of the site's own components couldn't be drawn, in a build that has to have them all (C5). */
export class NotDrawnError extends Error {
  constructor(readonly problem: NotDrawn) {
    super("not-drawn");
    this.name = "NotDrawnError";
  }
}

/** Whether opening `sessionId` is still the open site's: else a call for it changes nothing. */
export const isCurrent = (deps: Pick<PreviewDeps, "site">, sessionId: string) =>
  deps.site(sessionId).staleReason() === undefined;

/** `page`'s address under the server's base, each part of its path encoded. */
export const pageUrl = (host: string, port: number, base: string, page: PreviewPage) =>
  `http://${host}:${port}${base}${page.split("/").map(encodeURIComponent).join("/")}`;
