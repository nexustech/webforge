import { z } from "zod";
import { digestsOf } from "./manifest.js";
import { uploadOrder } from "./order.js";
import { inPieces } from "./pieces.js";
import {
  type BuildOutput,
  PublishError,
  type PublishErrorCode,
  type PublishEvent,
  type PublishedEvent,
  type Publisher,
  type TestResult,
  throwIfCancelled,
  type Verification,
} from "./publisher.js";
import { sleep } from "./sleep.js";

// Netlify publishing (research 08, spec/04 item 0.2) over its REST API, without the Netlify SDK:
// a file-digest deploy sends every file's SHA-1, Netlify answers with the digests it doesn't have,
// and only those files are uploaded. Every response is validated with zod (standards: zod at
// every network boundary). See https://docs.netlify.com/api/get-started/.

/** Netlify's API. */
const NETLIFY_API = "https://api.netlify.com/api/v1";

/** A Netlify publish profile's settings, stored in the `.wforge` file (no secrets). */
export type NetlifyDestination = {
  readonly siteId: string;
};

/** How to reach Netlify. */
export type NetlifyOptions = {
  /** A personal access token or an OAuth access token. Never logged or put in messages. */
  readonly token: string;
  /** Injectable for tests; defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
  readonly apiBase?: string;
  /** How often to check whether a deploy is live, and for how long. */
  readonly pollIntervalMs?: number;
  readonly pollTimeoutMs?: number;
  /** First retry delay after a network error or a 5xx; doubles each time. Default 1 s. */
  readonly retryBaseMs?: number;
};

/** How long the check after a publish may wait for Netlify's answers. */
const VERIFY_TIMEOUT_MS = 15_000;

/** Retries per request after a 429, a network error or a 5xx. */
const MAX_RETRIES = 3;
/** The longest we wait before a retry, whatever Netlify's headers ask for. */
const MAX_RETRY_DELAY_MS = 60_000;
/** How much of a file `fetch` takes at once. */
const PIECE_BYTES = 64 * 1024;

/**
 * A file as one try sends it: a stream of pieces, `movedOn` called as `fetch` takes each, until
 * `ended`. Node's `fetch` gives up when it has waited five minutes for an answer, and starts that
 * wait again only as it takes another piece: sent whole, a file that takes longer than that to go
 * up could never arrive (#2850).
 */
function fileToSend(bytes: Uint8Array, movedOn: (() => void) | undefined) {
  const pieces = inPieces(bytes, PIECE_BYTES);
  let over = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        // A try that has failed can go on being read for a moment: it isn't progress any more.
        if (!over) movedOn?.();
        const piece = pieces.next();
        if (piece.done === true) controller.close();
        else controller.enqueue(piece.value);
      },
    },
    // Only what's asked for: a piece taken is one the connection had room for.
    { highWaterMark: 0 },
  );
  return {
    stream,
    ended: () => {
      over = true;
    },
  };
}

const siteSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The site's live address, e.g. `https://rosas-bakery.netlify.app`. */
  ssl_url: z.string().nullish(),
  url: z.string().nullish(),
  /** The deploy the site serves. */
  published_deploy: z.object({ id: z.string() }).nullish(),
});

/** A Netlify site, as far as Webforge needs it. */
export type NetlifySite = z.infer<typeof siteSchema>;

const deploySchema = z.object({
  id: z.string(),
  site_id: z.string(),
  /** `preparing`, `prepared`, `uploading`, `uploaded`, `processing`, `ready`, `error`, … */
  state: z.string(),
  /** SHA-1 digests of the files Netlify still needs. */
  required: z.array(z.string()).nullish(),
  ssl_url: z.string().nullish(),
  url: z.string().nullish(),
  /** This deploy's own permanent address. */
  deploy_ssl_url: z.string().nullish(),
  created_at: z.string().nullish(),
  error_message: z.string().nullish(),
});

const formSchema = z.object({
  id: z.string(),
  name: z.string(),
  paths: z.array(z.string()).nullish(),
  fields: z.array(z.object({ name: z.string() })).nullish(),
});

const userSchema = z.object({ id: z.string() });

/** The HTTP status codes Netlify uses, mapped to what the app tells the user. */
function codeForStatus(status: number): PublishErrorCode {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not-found";
  if (status === 429) return "rate-limited";
  if (status === 400 || status === 422) return "rejected";
  return "failed";
}

/** Encodes a site path for a URL, segment by segment (`#` and `?` must not end the path). */
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/**
 * How long to wait before retrying `response`: Netlify's `Retry-After` (seconds) or
 * `X-RateLimit-Reset` (Unix time) when given, else exponential backoff from `baseMs`.
 */
function retryDelay(response: Response | null, attempt: number, baseMs: number): number {
  const retryAfter = Number(response?.headers.get("Retry-After") ?? Number.NaN);
  const reset = Number(response?.headers.get("X-RateLimit-Reset") ?? Number.NaN);
  const ms = Number.isFinite(retryAfter)
    ? retryAfter * 1000
    : Number.isFinite(reset)
      ? reset * 1000 - Date.now()
      : baseMs * 2 ** attempt;
  return Math.min(Math.max(ms, 0), MAX_RETRY_DELAY_MS);
}

/** Options of {@link netlifyRequester}: as {@link NetlifyOptions}, but signing in has no token yet. */
export type NetlifyRequestOptions = Omit<NetlifyOptions, "token"> & { readonly token?: string };

/**
 * Makes validated Netlify API requests: retries rate limits and transient errors, maps failures
 * to {@link PublishError} codes, and keeps the token out of every message.
 */
export function netlifyRequester(options: NetlifyRequestOptions) {
  const doFetch = options.fetch ?? fetch;
  const base = options.apiBase ?? NETLIFY_API;
  const retryBaseMs = options.retryBaseMs ?? 1_000;

  return async function request<T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    init: {
      body?: unknown;
      /** A file to send, in pieces; `movedOn` is called as they go. */
      bytes?: Uint8Array;
      movedOn?: (() => void) | undefined;
      signal?: AbortSignal | undefined;
    } = {},
  ): Promise<T> {
    throwIfCancelled(init.signal);
    const headers: Record<string, string> =
      options.token === undefined ? {} : { Authorization: `Bearer ${options.token}` };
    let body: string | undefined;
    if (init.bytes !== undefined) {
      headers["Content-Type"] = "application/octet-stream";
      // A stream's length has to be given, or it goes in chunks of a length Netlify isn't told.
      headers["Content-Length"] = String(init.bytes.byteLength);
    } else if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(init.body);
    }
    // Messages name the request, never the token or file contents.
    const what = `${method} ${path.split("?")[0]}`;
    // GET and PUT (file uploads) are safe to repeat; a POST that failed with a 5xx may have
    // happened, so only a 429 (refused before doing anything) retries it.
    const repeatable = method === "GET" || method === "PUT";
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      // A stream is read once: each try sends the file from its start.
      const file = init.bytes === undefined ? undefined : fileToSend(init.bytes, init.movedOn);
      try {
        response = await doFetch(`${base}${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
          // `fetch` can't send a stream again to where a redirect points, and says only that it
          // failed: a redirect is an answer here, so what's told is that Netlify gave one.
          ...(file === undefined ? {} : { body: file.stream, duplex: "half", redirect: "manual" }),
          ...(init.signal === undefined ? {} : { signal: init.signal }),
        }).finally(() => file?.ended());
      } catch (error) {
        throwIfCancelled(init.signal);
        if (!repeatable || attempt >= MAX_RETRIES) {
          throw new PublishError("network", `Netlify could not be reached (${what})`, {
            cause: error,
          });
        }
        await sleep(retryDelay(null, attempt, retryBaseMs), init.signal);
        continue;
      }
      if (response.ok) break;
      const retry =
        response.status === 429 || (repeatable && response.status >= 500 && response.status < 600);
      if (!retry || attempt >= MAX_RETRIES) {
        throw new PublishError(
          codeForStatus(response.status),
          `Netlify answered ${response.status} to ${what}`,
        );
      }
      await sleep(retryDelay(response, attempt, retryBaseMs), init.signal);
    }
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new PublishError("failed", `Netlify sent an unexpected response to ${what}`, {
        cause: parsed.error,
      });
    }
    return parsed.data;
  };
}

/** A small, typed client for the Netlify endpoints Webforge uses. */
export function netlifyClient(options: NetlifyOptions) {
  const request = netlifyRequester(options);
  const site = (siteId: string) => `/sites/${encodeURIComponent(siteId)}`;
  const deploy = (deployId: string) => `/deploys/${encodeURIComponent(deployId)}`;

  return {
    /** The signed-in user; fails with `unauthorized` if the token is invalid. */
    currentUser: (signal?: AbortSignal) => request("GET", "/user", userSchema, { signal }),
    listSites: (signal?: AbortSignal) =>
      request("GET", "/sites?filter=all", z.array(siteSchema), { signal }),
    getSite: (siteId: string, signal?: AbortSignal) =>
      request("GET", site(siteId), siteSchema, { signal }),
    /**
     * Creates a site; Netlify picks a random name if `name` is not given or taken. With its form
     * detection on if Netlify takes it (ADR 0006 decision 6): new sites have it off, and Netlify
     * Forms need it. `processing_settings` isn't in Netlify's published API reference, so a request
     * refused with it (`rejected`: 400 or 422) is made once more without it, and the site is
     * created either way.
     */
    createSite: async (name?: string, signal?: AbortSignal) => {
      const named = name === undefined ? {} : { name };
      try {
        return await request("POST", "/sites", siteSchema, {
          body: { ...named, processing_settings: { ignore_html_forms: false } },
          signal,
        });
      } catch (error) {
        if (!(error instanceof PublishError) || error.code !== "rejected") throw error;
        return request("POST", "/sites", siteSchema, { body: named, signal });
      }
    },
    /** Starts a file-digest deploy; `files` maps `/path` to SHA-1. */
    createDeploy: (siteId: string, files: Record<string, string>, signal?: AbortSignal) =>
      request("POST", `${site(siteId)}/deploys`, deploySchema, { body: { files }, signal }),
    getDeploy: (deployId: string, signal?: AbortSignal) =>
      request("GET", deploy(deployId), deploySchema, { signal }),
    /** Sends a file, calling `movedOn` as its pieces go (#2850). */
    uploadFile: (
      deployId: string,
      path: string,
      data: Uint8Array,
      signal?: AbortSignal,
      movedOn?: () => void,
    ) =>
      request("PUT", `${deploy(deployId)}/files/${encodePath(path)}`, z.unknown(), {
        bytes: data,
        movedOn,
        signal,
      }),
    listDeploys: (siteId: string, signal?: AbortSignal) =>
      request("GET", `${site(siteId)}/deploys`, z.array(deploySchema), { signal }),
    /** Makes an earlier deploy live again (rollback). */
    restoreDeploy: (siteId: string, deployId: string, signal?: AbortSignal) =>
      request(
        "POST",
        `${site(siteId)}/deploys/${encodeURIComponent(deployId)}/restore`,
        deploySchema,
        { signal },
      ),
    /** Forms Netlify detected in the site's deploys (Netlify Forms, B6). */
    listForms: (siteId: string, signal?: AbortSignal) =>
      request("GET", `${site(siteId)}/forms`, z.array(formSchema), { signal }),
  };
}

/** The client returned by {@link netlifyClient}. */
export type NetlifyClient = ReturnType<typeof netlifyClient>;

/** How long the check of a site's visitor access may take: a warning, never worth a wait. */
const ACCESS_TIMEOUT_MS = 5_000;

/** Options of {@link netlifySiteAccess}. */
export type NetlifyAccessOptions = {
  /** Asks the site's own address; the global `fetch` unless a test gives its own. */
  readonly fetchSite?: typeof fetch;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
};

/**
 * Whether visitors to Netlify site `siteId` reach the site or Netlify's login (4.4b's warning,
 * #723, #70): site protection, or a private project, sends them to `app.netlify.com/edge-access`,
 * which Netlify's API has no field for (ADR 0006 decision 6). The address asked is the site's own,
 * from `client`'s record of it, under the account it signs in as, never one given from outside. It's
 * asked once, without following a redirect or reading what comes back, within
 * {@link ACCESS_TIMEOUT_MS}: `protected` only for a redirect to Netlify's login, `public` for
 * any other answer. Throws {@link PublishError}: `network` or `timeout` when the site can't be
 * asked, `not-found` for a site without an address yet. Never puts the address in a message.
 */
export async function netlifySiteAccess(
  client: Pick<NetlifyClient, "getSite">,
  siteId: string,
  options: NetlifyAccessOptions = {},
): Promise<"protected" | "public"> {
  const { signal } = options;
  const site = await client.getSite(siteId, signal);
  const address = site.ssl_url ?? site.url;
  if (address === null || address === undefined) {
    throw new PublishError("not-found", "The Netlify site has no address yet");
  }
  const timeout = AbortSignal.timeout(options.timeoutMs ?? ACCESS_TIMEOUT_MS);
  const within = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  let answer: Response;
  try {
    answer = await (options.fetchSite ?? fetch)(address, {
      method: "GET",
      redirect: "manual",
      signal: within,
    });
  } catch (error) {
    throwIfCancelled(signal);
    if (timeout.aborted) {
      throw new PublishError("timeout", "The Netlify site didn't answer in time");
    }
    throw new PublishError("network", "The Netlify site couldn't be reached", { cause: error });
  }
  // What the page says is never needed: only where it sends visitors.
  await answer.body?.cancel().catch(() => undefined);
  if (answer.status < 300 || answer.status > 399) return "public";
  try {
    const to = new URL(answer.headers.get("location") ?? "", address);
    return to.hostname === "app.netlify.com" && to.pathname.startsWith("/edge-access")
      ? "protected"
      : "public";
  } catch {
    return "public";
  }
}

/**
 * Publishes to Netlify with a file-digest deploy: only files Netlify doesn't already have are
 * uploaded (assets first, `index.html` last), then the deploy goes live atomically. Netlify keeps
 * every deploy, so an earlier one can be restored with {@link NetlifyClient.restoreDeploy}.
 */
export function netlifyPublisher(options: NetlifyOptions): Publisher<NetlifyDestination> {
  const client = netlifyClient(options);
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;
  const pollTimeoutMs = options.pollTimeoutMs ?? 120_000;

  return {
    async test(dest, signal): Promise<TestResult> {
      try {
        await client.getSite(dest.siteId, signal);
        return { ok: true };
      } catch (error) {
        if (error instanceof PublishError) return { ok: false, code: error.code };
        throw error;
      }
    },

    async *publish(build: BuildOutput, dest, signal, movedOn): AsyncGenerator<PublishEvent> {
      yield { type: "preparing" };
      const files = digestsOf(build.files);
      const digests = Object.fromEntries(
        Object.entries(files).map(([path, digest]) => [`/${path}`, digest]),
      );
      const created = await client.createDeploy(dest.siteId, digests, signal);

      // Netlify lists digests, not paths; files with the same content are uploaded once.
      const required = new Set(created.required ?? []);
      const toUpload: string[] = [];
      for (const path of uploadOrder(build.files.keys())) {
        const digest = files[path];
        if (digest !== undefined && required.delete(digest)) toUpload.push(path);
      }
      for (const [done, path] of toUpload.entries()) {
        yield { type: "uploading", path, done, total: toUpload.length };
        const data = build.files.get(path);
        if (data !== undefined) await client.uploadFile(created.id, path, data, signal, movedOn);
      }

      let deploy = created;
      const deadline = Date.now() + pollTimeoutMs;
      while (deploy.state !== "ready") {
        if (deploy.state === "error") {
          throw new PublishError("rejected", "Netlify could not process the deploy");
        }
        if (Date.now() > deadline) {
          throw new PublishError("timeout", "Netlify did not finish the deploy in time");
        }
        await sleep(pollIntervalMs, signal);
        deploy = await client.getDeploy(created.id, signal);
        // Netlify is at work on it, for as long as the deadline above gives it.
        movedOn?.();
      }

      yield {
        type: "published",
        url: deploy.ssl_url ?? deploy.url ?? deploy.deploy_ssl_url ?? "",
        uploaded: toUpload.length,
        unchanged: build.files.size - toUpload.length,
        // A Netlify deploy is a whole new version of the site: files it lacks are simply gone.
        removed: 0,
        version: deploy.id,
      };
    },

    /**
     * Restores `version`, an earlier deploy of the site, if Netlify still lists it as ready (it
     * keeps deploys for a time that depends on the account): the site serves it again at once,
     * with nothing sent. A deploy it no longer lists gives `undefined`, to rebuild instead.
     */
    async restore(version, dest, signal): Promise<PublishedEvent | undefined> {
      const deploys = await client.listDeploys(dest.siteId, signal);
      if (!deploys.some(({ id, state }) => id === version && state === "ready")) return undefined;
      const restored = await client.restoreDeploy(dest.siteId, version, signal);
      const site = await client.getSite(dest.siteId, signal);
      return {
        type: "published",
        url: site.ssl_url ?? site.url ?? restored.ssl_url ?? restored.url ?? "",
        uploaded: 0,
        unchanged: 0,
        removed: 0,
        version,
        restored: true,
      };
    },

    /**
     * Netlify says itself which deploy a site serves: the one just made is live once it's ready
     * and the site's published deploy. Nothing is fetched from the site, so a page Netlify
     * rewrote (its forms) or a CDN still on the old one can't mislead the check.
     */
    async verify(published, dest, signal): Promise<Verification> {
      const { version } = published;
      if (version === undefined || signal.aborted) return { status: "unchecked" };
      const within = AbortSignal.any([signal, AbortSignal.timeout(VERIFY_TIMEOUT_MS)]);
      try {
        const [deploy, site] = await Promise.all([
          client.getDeploy(version, within),
          client.getSite(dest.siteId, within),
        ]);
        return deploy.state === "ready" && site.published_deploy?.id === version
          ? { status: "live" }
          : { status: "different" };
      } catch {
        return signal.aborted ? { status: "unchecked" } : { status: "unreachable" };
      }
    },
  };
}
