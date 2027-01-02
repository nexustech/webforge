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
  /**
   * How long each call somebody waits for may take, its retries, the waits between them and every
   * page of a list included (#3138): then it fails as `timeout`. None for a publish, whose files
   * take as long as they do.
   */
  readonly timeLimitMs?: number;
  /** How long a cancelled publish may take to find out what became of it (#3144). Default 10 s. */
  readonly cancelLimitMs?: number;
};

/** How long the check after a publish may wait for Netlify's answers. */
const VERIFY_TIMEOUT_MS = 15_000;

/** Retries per request after a 429, a network error or a 5xx. */
const MAX_RETRIES = 3;
/** The longest we wait before a retry, whatever Netlify's headers ask for. */
const MAX_RETRY_DELAY_MS = 60_000;
/** How many sites are asked for at once: the most Netlify gives. */
const SITES_PER_PAGE = 100;
/** Far more pages than any account has (10,000 sites), so a list that never ends does. */
const MAX_SITE_PAGES = 100;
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
  /** When it went live, if it has; Netlify doesn't document when exactly it's set (#3178). */
  published_at: z.string().nullish(),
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

/** Whether `Link`, the header of a page of a list, names one after it. */
const hasNextPage = (link: string | null) => /;\s*rel="?next\b/i.test(link ?? "");

/** Stops a call, and says when it's to end: a retry that would wait past it isn't waited for. */
type Within = {
  readonly signal?: AbortSignal | undefined;
  readonly endsAt?: number | undefined;
  /**
   * Ends a request that has gone, in place of `signal`, which then only stops another try: for one
   * that may have done its work already, whose answer is needed after a cancel (#3144).
   */
  readonly sent?: AbortSignal | undefined;
};

/** What a request sends, and how it's stopped. */
type RequestInit = Within & {
  readonly body?: unknown;
  /** A file to send, in pieces; `movedOn` is called as they go. */
  readonly bytes?: Uint8Array;
  readonly movedOn?: (() => void) | undefined;
};

/** Options of {@link netlifyRequester}: as {@link NetlifyOptions}, but signing in has no token yet. */
export type NetlifyRequestOptions = Omit<NetlifyOptions, "token"> & { readonly token?: string };

/**
 * Makes validated Netlify API requests: retries rate limits and transient errors, maps failures
 * to {@link PublishError} codes, and keeps the token out of every message. `page` is one page of
 * a list, with whether there's another.
 */
export function netlifyRequester(options: NetlifyRequestOptions) {
  const doFetch = options.fetch ?? fetch;
  const base = options.apiBase ?? NETLIFY_API;
  const retryBaseMs = options.retryBaseMs ?? 1_000;

  const page = async <T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
  ): Promise<{ readonly data: T; readonly more: boolean }> => {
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
    /** Waits before trying again, or fails with `why` when the call would end first. */
    const waitToRetry = async (from: Response | null, attempt: number, why: PublishError) => {
      const ms = retryDelay(from, attempt, retryBaseMs);
      if (init.endsAt !== undefined && Date.now() + ms >= init.endsAt) throw why;
      await sleep(ms, init.signal);
    };
    const ends = init.sent ?? init.signal;
    // Whether an earlier try got no answer: it may have done its work all the same.
    let unanswered = false;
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
          ...(ends === undefined ? {} : { signal: ends }),
        }).finally(() => file?.ended());
      } catch (error) {
        // One left to answer isn't cancelled: whether it did its work isn't known.
        if (init.sent === undefined) throwIfCancelled(init.signal);
        const unreachable = new PublishError("network", `Netlify could not be reached (${what})`, {
          cause: error,
        });
        if (!repeatable || attempt >= MAX_RETRIES) throw unreachable;
        unanswered = true;
        await waitToRetry(null, attempt, unreachable);
        continue;
      }
      if (response.ok) break;
      const retry =
        response.status === 429 || (repeatable && response.status >= 500 && response.status < 600);
      const refused = new PublishError(
        codeForStatus(response.status),
        `Netlify answered ${response.status} to ${what}`,
        { unsure: unanswered && method !== "GET" },
      );
      if (!retry || attempt >= MAX_RETRIES) throw refused;
      if (response.status >= 500) unanswered = true;
      await waitToRetry(response, attempt, refused);
    }
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new PublishError("failed", `Netlify sent an unexpected response to ${what}`, {
        cause: parsed.error,
      });
    }
    return { data: parsed.data, more: hasNextPage(response.headers.get("Link")) };
  };
  const request = async <T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    init?: RequestInit,
  ): Promise<T> => (await page(method, path, schema, init)).data;
  return { request, page };
}

/** A small, typed client for the Netlify endpoints Webforge uses. */
export function netlifyClient(options: NetlifyOptions) {
  const { request, page } = netlifyRequester(options);
  const { timeLimitMs } = options;
  /** Runs `call`, all its requests within the time limit, if there's one. */
  const limited = async <T>(
    signal: AbortSignal | undefined,
    call: (within: Within) => Promise<T>,
  ): Promise<T> => {
    if (timeLimitMs === undefined) return call({ signal });
    const timeout = AbortSignal.timeout(timeLimitMs);
    const either = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
    try {
      return await call({ signal: either, endsAt: Date.now() + timeLimitMs });
    } catch (error) {
      throwIfCancelled(signal);
      if (!timeout.aborted) throw error;
      throw new PublishError("timeout", "Netlify did not answer in time", { cause: error });
    }
  };
  const site = (siteId: string) => `/sites/${encodeURIComponent(siteId)}`;
  const deploy = (deployId: string) => `/deploys/${encodeURIComponent(deployId)}`;

  return {
    /** The signed-in user; fails with `unauthorized` if the token is invalid. */
    currentUser: (signal?: AbortSignal) =>
      limited(signal, (within) => request("GET", "/user", userSchema, within)),
    /**
     * Every site of the account (#3145), a page at a time by its number: never the address the
     * answer's `Link` header gives, as the token goes with each request. A page that fails fails
     * it all, so a part of the list never passes for the whole.
     */
    listSites: (signal?: AbortSignal) =>
      limited(signal, async (within) => {
        // By id: one that moves to the next page meanwhile comes twice.
        const sites = new Map<string, NetlifySite>();
        for (let number = 1; number <= MAX_SITE_PAGES; number++) {
          const { data, more } = await page(
            "GET",
            `/sites?filter=all&per_page=${SITES_PER_PAGE}&page=${number}`,
            z.array(siteSchema),
            within,
          );
          for (const each of data) if (!sites.has(each.id)) sites.set(each.id, each);
          if (!more) return [...sites.values()];
        }
        throw new PublishError("failed", "Netlify's list of sites did not end");
      }),
    getSite: (siteId: string, signal?: AbortSignal) =>
      limited(signal, (within) => request("GET", site(siteId), siteSchema, within)),
    /**
     * Creates a site; Netlify picks a random name if `name` is not given or taken. With its form
     * detection on if Netlify takes it (ADR 0006 decision 6): new sites have it off, and Netlify
     * Forms need it. `processing_settings` isn't in Netlify's published API reference, so a request
     * refused with it (`rejected`: 400 or 422) is made once more without it, and the site is
     * created either way.
     */
    createSite: (name?: string, signal?: AbortSignal) =>
      limited(signal, async (within) => {
        const named = name === undefined ? {} : { name };
        try {
          return await request("POST", "/sites", siteSchema, {
            body: { ...named, processing_settings: { ignore_html_forms: false } },
            ...within,
          });
        } catch (error) {
          if (!(error instanceof PublishError) || error.code !== "rejected") throw error;
          return request("POST", "/sites", siteSchema, { body: named, ...within });
        }
      }),
    /** Starts a file-digest deploy; `files` maps `/path` to SHA-1. `sent` as {@link Within}'s. */
    createDeploy: (
      siteId: string,
      files: Record<string, string>,
      signal?: AbortSignal,
      sent?: AbortSignal,
    ) =>
      request("POST", `${site(siteId)}/deploys`, deploySchema, { body: { files }, signal, sent }),
    /** Asks Netlify to stop a deploy under way; one that is `ready` is live already. */
    cancelDeploy: (deployId: string, signal?: AbortSignal) =>
      request("POST", `${deploy(deployId)}/cancel`, deploySchema, { signal }),
    getDeploy: (deployId: string, signal?: AbortSignal) =>
      limited(signal, (within) => request("GET", deploy(deployId), deploySchema, within)),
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
    /** Makes an earlier deploy live again (rollback). `sent` as {@link Within}'s. */
    restoreDeploy: (siteId: string, deployId: string, signal?: AbortSignal, sent?: AbortSignal) =>
      request(
        "POST",
        `${site(siteId)}/deploys/${encodeURIComponent(deployId)}/restore`,
        deploySchema,
        { signal, sent },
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

/** The states of a deploy that will never go live: one cancelled is an `error`, as a failed one. */
const STOPPED_STATES: ReadonlySet<string> = new Set(["error", "canceled", "cancelled", "rejected"]);

/** Aborts `ms` after `signal` does: how long what's left to answer has once the person cancels. */
function endsAfter(signal: AbortSignal, ms: number): AbortSignal {
  const late = new AbortController();
  const start = () => {
    AbortSignal.timeout(ms).addEventListener("abort", () => late.abort(), { once: true });
  };
  if (signal.aborted) start();
  else signal.addEventListener("abort", start, { once: true });
  return late.signal;
}

/**
 * Whether a request to change the site that failed may have done its work all the same: refused, it
 * did nothing, unless an earlier try of it got no answer.
 */
function mayHaveWorked(error: unknown): boolean {
  if (!(error instanceof PublishError)) return true;
  const { code, unsure } = error;
  return unsure || code === "network" || code === "timeout" || code === "failed";
}

/** `error`, a publish's, saying whether what it was publishing may be live: `unsure`. */
function endedBy(error: unknown, unsure: boolean): PublishError {
  const known = error instanceof PublishError;
  return new PublishError(
    known ? error.code : "failed",
    known ? error.message : "Publishing to Netlify stopped",
    { cause: error, unsure },
  );
}

/** What a request to change the site that failed after a cancel means. */
function cancelledBy(error: unknown): PublishError {
  return new PublishError("cancelled", "Publishing was cancelled", {
    cause: error,
    unsure: mayHaveWorked(error),
  });
}

/**
 * How long after its publish a deploy that still waits for files has been given up on: nobody is
 * sending them, as a publish under way isn't asked about (#3178).
 */
const ABANDONED_AFTER_MS = 10 * 60_000;

/**
 * What became of a deploy (#3178): `live`, the site serves it; `replaced`, it has been live and the
 * site serves another now; `stopped`, it never will be, a file it lacks included; `working`, Netlify
 * hasn't finished it; or `unknown`, as Netlify no longer has it, or doesn't say it was ever live.
 * `at`: when it went live, if Netlify says.
 */
export type DeployStanding =
  | { readonly standing: "live" | "replaced"; readonly at?: string }
  | { readonly standing: "stopped" | "working" | "unknown" };

/**
 * Asks Netlify what became of deploy `deployId` of site `siteId`, sent at `sentAt`. One made live
 * again (`restored`) was ready all along, and has been live before: only the site serving it says
 * that the restore worked. Throws {@link PublishError} when Netlify can't be asked now.
 */
export async function deployStanding(
  client: Pick<NetlifyClient, "getDeploy" | "getSite">,
  {
    siteId,
    deployId,
    sentAt,
    restored = false,
  }: {
    readonly siteId: string;
    readonly deployId: string;
    readonly sentAt: Date;
    readonly restored?: boolean;
  },
  { signal, now = Date.now() }: { readonly signal?: AbortSignal; readonly now?: number } = {},
): Promise<DeployStanding> {
  let deploy: Awaited<ReturnType<NetlifyClient["getDeploy"]>>;
  try {
    deploy = await client.getDeploy(deployId, signal);
  } catch (error) {
    if (error instanceof PublishError && error.code === "not-found") return { standing: "unknown" };
    throw error;
  }
  if (deploy.site_id !== siteId) return { standing: "unknown" };
  if (STOPPED_STATES.has(deploy.state)) return { standing: "stopped" };
  if (deploy.state === "uploading") {
    const abandoned = now - sentAt.getTime() > ABANDONED_AFTER_MS;
    return { standing: abandoned ? "stopped" : "working" };
  }
  if (deploy.state !== "ready") return { standing: "working" };
  const at = z.iso.datetime({ offset: true }).safeParse(deploy.published_at);
  const when = at.success ? { at: new Date(at.data).toISOString() } : {};
  const site = await client.getSite(siteId, signal);
  if (site.published_deploy?.id === deployId) return { standing: "live", ...when };
  return at.success && !restored ? { standing: "replaced", ...when } : { standing: "unknown" };
}

/**
 * Publishes to Netlify with a file-digest deploy: only files Netlify doesn't already have are
 * uploaded (assets first, `index.html` last), then the deploy goes live atomically. Netlify keeps
 * every deploy, so an earlier one can be restored with {@link NetlifyClient.restoreDeploy}.
 *
 * Netlify goes on with a deploy that has all its files, whether or not anyone waits for it. So a
 * cancel asks Netlify to stop it, and what the deploy then says decides how the publish ends
 * (#3144): `cancelled`, `published` as it was too late, or `cancelled` and `unsure`. A failure is
 * `unsure` too once Netlify may have every file, unless Netlify says it stopped or refused the last
 * (#3178): `mayGoLive` comes just before.
 */
export function netlifyPublisher(options: NetlifyOptions): Publisher<NetlifyDestination> {
  const client = netlifyClient(options);
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;
  const pollTimeoutMs = options.pollTimeoutMs ?? 120_000;
  const cancelLimitMs = options.cancelLimitMs ?? 10_000;

  /**
   * Has Netlify stop deploy `id`, which has all its files, and gives it if it's live all the same;
   * otherwise throws `cancelled`, `unsure` when Netlify hasn't settled it, or said, before `late`.
   */
  const stopDeploy = async (id: string, late: AbortSignal) => {
    // Not waited for: refused, or never answered, the deploy itself says what came of it.
    void client.cancelDeploy(id, late).catch(() => undefined);
    try {
      for (;;) {
        const deploy = await client.getDeploy(id, late);
        if (deploy.state === "ready") return deploy;
        if (STOPPED_STATES.has(deploy.state)) break;
        await sleep(pollIntervalMs, late);
      }
    } catch (error) {
      // One that's gone can't go live.
      if (!(error instanceof PublishError) || error.code !== "not-found") {
        throw new PublishError("cancelled", "Netlify did not say whether the deploy stopped", {
          cause: error,
          unsure: true,
        });
      }
    }
    throw new PublishError("cancelled", "Publishing was cancelled");
  };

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
      const late = endsAfter(signal, cancelLimitMs);
      // Left to answer once it's asked for: a deploy with nothing to send goes live by itself, and
      // only its id can stop it.
      const created = await client
        .createDeploy(dest.siteId, digests, signal, late)
        .catch((error: unknown) => {
          throw signal.aborted ? cancelledBy(error) : error;
        });

      // Netlify lists digests, not paths; files with the same content are uploaded once.
      const required = new Set(created.required ?? []);
      const toUpload: string[] = [];
      for (const path of uploadOrder(build.files.keys())) {
        const digest = files[path];
        if (digest !== undefined && required.delete(digest)) toUpload.push(path);
      }
      let deploy = created;
      // Whether Netlify may have every file: only then can the deploy go live.
      let complete = toUpload.length === 0;
      // Whether the last file's own upload is what failed, as Netlify may have refused it.
      let sending = false;
      try {
        if (complete) yield { type: "mayGoLive", version: created.id };
        for (const [done, path] of toUpload.entries()) {
          yield { type: "uploading", path, done, total: toUpload.length };
          throwIfCancelled(signal);
          if (done === toUpload.length - 1) {
            yield { type: "mayGoLive", version: created.id };
            complete = true;
          }
          const data = build.files.get(path);
          sending = true;
          if (data !== undefined) await client.uploadFile(created.id, path, data, signal, movedOn);
          sending = false;
        }

        if (deploy.state !== "ready") yield { type: "finishing" };
        const deadline = Date.now() + pollTimeoutMs;
        while (deploy.state !== "ready") {
          if (STOPPED_STATES.has(deploy.state)) {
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
      } catch (error) {
        if (!signal.aborted) {
          const code = error instanceof PublishError ? error.code : undefined;
          // Netlify said how it ended: the deploy stopped, or it's gone and can't go live.
          const settled = code === "rejected" || code === "not-found";
          throw endedBy(error, complete && (sending ? mayHaveWorked(error) : !settled));
        }
        if (!complete) {
          // It can't go live, whatever Netlify answers, so nobody waits for that.
          void client.cancelDeploy(created.id, late).catch(() => undefined);
          throw error;
        }
        deploy = await stopDeploy(created.id, late);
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
     * Restores `version`, an earlier deploy of the site, if Netlify still has it as ready (it
     * keeps deploys for a time that depends on the account): the site serves it again at once,
     * with nothing sent. One it no longer has gives `undefined`, to rebuild instead. Asked for by
     * its id, so however many have been made since, it's found (#3145). One this account may not
     * see is one of these too: the destination was given another account's site since. A cancel
     * counts until the restore is sent; Netlify can't undo one, so from then on it's left to finish.
     * `mayGoLive` is called just before: one that then gets no answer may have worked (#3178).
     */
    async restore(version, dest, signal, mayGoLive): Promise<PublishedEvent | undefined> {
      const deploy = await client.getDeploy(version, signal).catch(async (error: unknown) => {
        const code = error instanceof PublishError ? error.code : undefined;
        // Refused: the deploy only, or the sign-in, which the site's own answer tells by failing.
        if (code === "unauthorized") await client.getSite(dest.siteId, signal);
        if (code === "unauthorized" || code === "not-found") return undefined;
        throw error;
      });
      if (deploy?.state !== "ready" || deploy.site_id !== dest.siteId) return undefined;
      const late = endsAfter(signal, cancelLimitMs);
      throwIfCancelled(signal);
      mayGoLive?.();
      const restored = await client
        .restoreDeploy(dest.siteId, version, signal, late)
        .catch((error: unknown) => {
          throw signal.aborted ? cancelledBy(error) : endedBy(error, mayHaveWorked(error));
        });
      // Live by now: only its address is asked for, which the restore's own answer has too.
      const site = await client.getSite(dest.siteId, late).catch(() => undefined);
      return {
        type: "published",
        url: site?.ssl_url ?? site?.url ?? restored.ssl_url ?? restored.url ?? "",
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
