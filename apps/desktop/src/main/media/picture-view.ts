import { randomUUID } from "node:crypto";
import type { ImageConversion } from "@webforge/model";
import { MAX_MEDIA_BYTES } from "../../shared/ipc/media.js";
import {
  PICTURE_FAILURES,
  PICTURE_PATHS,
  PICTURE_VIEW_SCHEME,
  type PictureFailure,
  type PictureJob,
} from "../../shared/picture-view-protocol.js";
import { bodyOf } from "../body-of.js";
import type { OpenSealedWindow } from "../sealed-windows.js";

/** How often the window is looked at. Time is counted in these, never by the clock. */
const TICK_MS = 500;

/** How long the window may take to start and ask for its first picture, on a slow computer. */
const START_MS = 15_000;

/** How long a picture may take, from when the page is given it (12.6 s at most, as measured). */
const PICTURE_MS = 60_000;

/** The most the page may ask main for from one picture to the next: it asks for four things. */
const REQUESTS_MAX = 20;

/** What came of a picture in the window: the bytes made, why there are none, or the window went. */
type PictureOutcome =
  | { readonly status: "made"; readonly data: Uint8Array<ArrayBuffer> }
  | { readonly status: "failed"; readonly reason: PictureFailure }
  | { readonly status: "lost"; readonly timedOut: boolean };

/** What the window is made with. */
export type PictureViewDeps = {
  readonly open: OpenSealedWindow;
  /** The page's script, as it's built. */
  readonly script: () => Promise<string>;
  /** Its process went before it was given a picture: a crash of Webforge's own. */
  readonly onStartCrash: (exitCode: number) => void;
};

/** One hidden window; see {@link createPictureView}. */
export type PictureView = {
  /** Makes `picture` as `to` says. One at a time. Never rejects. */
  make(picture: Uint8Array, to: ImageConversion): Promise<PictureOutcome>;
  /** Ends it, whatever it's doing. */
  end(): void;
  /** Whether it has ended. */
  ended(): boolean;
};

const PAGE = `<!doctype html><meta charset="utf-8"><title></title><script src="${PICTURE_PATHS.script}"></script>`;

const answered = (body: string, type: string) =>
  new Response(body, { headers: { "content-type": `${type}; charset=utf-8` } });

const refused = () => new Response(null, { status: 404 });

/** Counts windows, for each one's own address. */
let views = 0;

/**
 * The hidden window added pictures are made usable in (#2861), and main's hold on it. Its page asks
 * for each picture and posts what it made; every request comes here, and none is believed: only the
 * picture under way counts, once, and what comes back is checked as any file is
 * (`site-media.ts`). A picture that hangs or crashes the page loses the window, and nothing else.
 */
export function createPictureView(deps: PictureViewDeps): PictureView {
  views += 1;
  const origin = `${PICTURE_VIEW_SCHEME}://view-${views}`;
  let ended = false;
  let started = false;
  let requests = 0;
  /** How long the page has been starting, or at its picture. */
  let ticks = 0;
  /** The page's own ask for a picture, held until there is one. */
  let giveNext: ((response: Response) => void) | undefined;
  /** The picture under way, from when it's asked for. */
  let current:
    | {
        readonly job: PictureJob;
        readonly picture: Uint8Array;
        given: boolean;
        readonly settle: (outcome: PictureOutcome) => void;
      }
    | undefined;

  const lose = (timedOut = false) => {
    if (ended) return;
    ended = true;
    clearInterval(watch);
    window?.destroy();
    giveNext?.(refused());
    current?.settle({ status: "lost", timedOut });
    current = undefined;
  };

  /** Gives the page the picture under way, once both are there. */
  const give = () => {
    if (giveNext === undefined || current === undefined || current.given) return;
    current.given = true;
    ticks = 0;
    requests = 0;
    giveNext(answered(JSON.stringify(current.job), "application/json"));
    giveNext = undefined;
  };

  /** Settles the picture `id` with `outcome`, unless it's over: only the first answer counts. */
  const finish = (
    id: string,
    outcome: Exclude<PictureOutcome, { status: "lost" }> | undefined,
  ): Response => {
    const done = current;
    if (done === undefined || !done.given || done.job.id !== id) return refused();
    if (outcome === undefined) {
      // More than was asked for, or no answer the page gives.
      lose();
      return refused();
    }
    current = undefined;
    done.settle(outcome);
    return new Response(null, { status: 204 });
  };

  /** What the page posted for the picture under way: the bytes it made. */
  const made = async (id: string, request: Request): Promise<Response> => {
    if (current?.job.id !== id) return refused();
    const data = await bodyOf(request, MAX_MEDIA_BYTES);
    return finish(id, data === "too-large" ? undefined : { status: "made", data });
  };

  /** Or why it made none. */
  const failed = async (id: string, request: Request): Promise<Response> => {
    const body = await bodyOf(request, 100);
    const said = body === "too-large" ? "" : Buffer.from(body).toString("utf8");
    const reason = PICTURE_FAILURES.find((each) => each === said);
    return finish(id, reason === undefined ? undefined : { status: "failed", reason });
  };

  const respond = async (request: Request): Promise<Response> => {
    if (ended) return refused();
    requests += 1;
    if (requests > REQUESTS_MAX) {
      lose();
      return refused();
    }
    const path = request.url.slice(origin.length);
    const idAfter = (start: string) =>
      path.startsWith(start) ? path.slice(start.length) : undefined;
    if (request.method === "POST") {
      const madeId = idAfter(PICTURE_PATHS.made);
      if (madeId !== undefined) return made(madeId, request);
      const failedId = idAfter(PICTURE_PATHS.failed);
      return failedId === undefined ? refused() : failed(failedId, request);
    }
    if (request.method !== "GET") return refused();
    if (path === PICTURE_PATHS.page) return answered(PAGE, "text/html");
    if (path === PICTURE_PATHS.script) return answered(await deps.script(), "text/javascript");
    if (path === PICTURE_PATHS.next) {
      started = true;
      // One ask at a time: another in its place leaves the first with nothing.
      giveNext?.(refused());
      return new Promise((resolve) => {
        giveNext = resolve;
        give();
      });
    }
    if (current?.given === true && idAfter(PICTURE_PATHS.picture) === current.job.id) {
      return new Response(current.picture as Uint8Array<ArrayBuffer>, {
        headers: { "content-type": "application/octet-stream" },
      });
    }
    return refused();
  };

  const watch = setInterval(() => {
    // Waiting for a picture takes as long as it takes.
    if (started && current === undefined) return;
    ticks += 1;
    const waited = ticks * TICK_MS;
    // Given a picture, or it should soon have asked for one: it asks again after each answer.
    if (waited >= (current?.given === true ? PICTURE_MS : START_MS)) lose(current?.given === true);
  }, TICK_MS);

  const window = deps.open(origin, respond);
  window?.onGone((exitCode) => {
    if (ended) return;
    const starting = !started;
    lose();
    if (starting && exitCode !== undefined) deps.onStartCrash(exitCode);
  });
  // There's one open already.
  if (window === undefined) lose();

  return {
    make: (picture, { mimeType, width, height, orientation }) =>
      new Promise((settle) => {
        if (ended) {
          settle({ status: "lost", timedOut: false });
          return;
        }
        ticks = 0;
        const job = {
          id: randomUUID(),
          mimeType,
          width,
          height,
          orientation,
          maxBytes: MAX_MEDIA_BYTES,
        };
        current = { job, picture, given: false, settle };
        give();
      }),
    end: () => lose(),
    ended: () => ended,
  };
}
