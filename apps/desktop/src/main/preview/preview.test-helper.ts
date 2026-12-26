import type { SiteSnapshot } from "@webforge/model";
import { vi } from "vitest";
import type { PreviewJob, PreviewOutcome } from "../../shared/export-worker-protocol.js";
import type { PreviewBuilder } from "./preview-builder.js";
import type { PreviewDeps } from "./preview-deps.js";
import type { OpenBrowsers, PreviewBuild, PreviewServer } from "./preview-server.js";

/** The opening of the site the window was loaded for, and the one a hand-off opens (#663). */
export const SITE_A = "11111111-1111-4111-8111-111111111111";
export const SITE_B = "22222222-2222-4222-8222-222222222222";

export const BASE = "/0123456789abcdef0123456789abcdef/";
/** The phone's own base, a secret apart from this computer's (S9). */
export const PHONE_BASE = "/fedcba9876543210fedcba9876543210/";

/** A server that records what it was asked; `local` listens on 5001, `network` on 5002. */
export function fakePreviewServer() {
  const watchers: (() => boolean)[] = [];
  const phoneStoppedListeners: (() => void)[] = [];
  let watching = 0;
  const server = {
    base: BASE,
    phoneBase: (): string | undefined => PHONE_BASE,
    onPhoneStopped: (listener: () => void) => phoneStoppedListeners.push(listener),
    listen: vi.fn(async (scope: "local" | "network", _host?: string) =>
      scope === "local" ? 5001 : 5002,
    ),
    stop: vi.fn(async (_scope: "local" | "network") => undefined),
    openNow: (): OpenBrowsers => ({ streams: new Set(), tabs: 0 }),
    update: vi.fn((_build: PreviewBuild, _more?: boolean) => undefined),
    showVersion: vi.fn((_build: PreviewBuild) => undefined),
    showCapture: vi.fn((_build: PreviewBuild | undefined) => undefined),
    show: vi.fn((_page: string) => undefined),
    watching: () => watching,
    onWatch: (listener: () => boolean) => watchers.push(listener),
    failed: vi.fn((_message?: string, _openBefore?: OpenBrowsers, _more?: boolean) => undefined),
    notComing: vi.fn(() => undefined),
    close: vi.fn(async () => undefined),
  } satisfies PreviewServer;
  return {
    server,
    /** A browser starts watching. */
    watch: () => {
      watching++;
      for (const watcher of watchers) watcher();
    },
    /** The server stops the phone's listener by itself, unused. */
    idle: () => {
      for (const listener of phoneStoppedListeners) listener();
    },
  };
}

/**
 * What the preview reaches, faked: one server and one builder, each recording what it was asked,
 * and `opened`, the opening that is open now.
 */
export function fakePreview(overrides: Partial<PreviewDeps> = {}) {
  const { server, watch, idle } = fakePreviewServer();
  let onBuilt: (outcome: PreviewOutcome) => void = () => undefined;
  // The builder's way to the site's Media, and the opening that is open now.
  let readMedia: Parameters<PreviewDeps["startBuilder"]>[1] = async () => undefined;
  const opened = { sessionId: SITE_A as string | undefined };
  const media = vi.fn(async (_sessionId: string, _hash: string) => undefined);
  const builder = {
    request: vi.fn((_job: PreviewJob) => undefined),
    busy: vi.fn(() => false),
    close: vi.fn(() => undefined),
  } satisfies PreviewBuilder;
  const deps: PreviewDeps = {
    startServer: vi.fn(() => server),
    startBuilder: vi.fn((built, read) => {
      onBuilt = built;
      readMedia = read;
      return builder;
    }),
    site: (sessionId) => ({
      staleReason: () =>
        opened.sessionId === undefined
          ? "no-site"
          : opened.sessionId === sessionId
            ? undefined
            : "stale-session",
      readMedia: (hash) => media(sessionId, hash),
    }),
    jobFor: async (snapshot: SiteSnapshot) => ({
      type: "preview",
      snapshot,
      fonts: [],
      families: [],
    }),
    openInBrowser: vi.fn(async () => true),
    networkAddress: () => "192.168.1.23",
    hasAddress: () => true,
    phoneStopped: vi.fn(() => undefined),
    ...overrides,
  };
  return {
    deps,
    server,
    builder,
    /** The names of the sites the builder was asked for, in turn. */
    built: () => builder.request.mock.calls.map(([job]) => job.snapshot.name),
    watch,
    finish: (outcome: PreviewOutcome) => onBuilt(outcome),
    idle,
    /** What the builder asks for: a file's bytes, from the site the preview was started for. */
    read: (hash: string) => readMedia(hash),
    opened,
    media,
  };
}
