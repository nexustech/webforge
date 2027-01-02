import { createHash } from "node:crypto";

// An in-memory stand-in for the Netlify endpoints netlifyClient uses, as an injectable `fetch`:
// the publish package's tests call it directly, and e2e's mock Netlify server answers HTTP with it
// (#70). It keeps state like the real service: content Netlify already has is not required again,
// a deploy goes live once every required file is uploaded, and old deploys can be restored.

/** A file's SHA-1, as Netlify's digest deploy names it. */
const sha1 = (data: Uint8Array): string => createHash("sha1").update(data).digest("hex");

type FakeDeploy = {
  id: string;
  site_id: string;
  files: Record<string, string>;
  required: string[];
  state: string;
  created_at: string;
  published_at: string | null;
};

export const FAKE_TOKEN = "test-token";
export const FAKE_CLIENT_ID = "webforge-test-client";

/** Options of {@link fakeNetlify}. */
export type FakeNetlifyOptions = {
  /**
   * Where a site named `name` is served: `https://<name>.netlify.app`, as Netlify serves it, unless
   * a test serves its sites itself (e2e's mock Netlify, #70).
   */
  readonly addressOf?: (name: string) => string;
};

export function fakeNetlify({
  addressOf = (name) => `https://${name}.netlify.app`,
}: FakeNetlifyOptions = {}) {
  /** Its sites, each with whether Netlify finds its forms (form detection, off for a new site). */
  const sites = new Map<
    string,
    { id: string; name: string; current: string | null; forms: boolean }
  >();
  const deploys = new Map<string, FakeDeploy>();
  const blobs = new Map<string, Uint8Array>();
  const requests: { method: string; path: string }[] = [];
  const failures: {
    method: string;
    pattern: RegExp;
    status: number | "network";
    headers: Record<string, string>;
  }[] = [];
  let ids = 0;
  /** How many polls a deploy stays in "processing" once its files are uploaded. */
  let processingPolls = 1;
  let finalState = "ready";
  /** What asking to cancel a deploy does. */
  let whenCancelled: "stops" | "too-late" | "ignored" = "stops";
  const tickets = new Map<string, { id: string; authorized: boolean; polls: number }>();
  /** How many polls a ticket stays unapproved; `null` never approves. */
  let approveAfter: number | null = 1;
  /** Whether nothing answers, as with no connection (#3178). */
  let unreachable = false;

  /** Ends `deploy` in `state`: when it's ready, its site serves it, unless it's told not to. */
  const end = (deploy: FakeDeploy, state: string, served = true) => {
    deploy.state = state;
    const site = sites.get(deploy.site_id);
    if (state !== "ready" || !served || site === undefined) return;
    site.current = deploy.id;
    deploy.published_at = new Date().toISOString();
  };

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const siteJson = ({
    current,
    forms: _,
    ...site
  }: {
    id: string;
    name: string;
    current: string | null;
    forms: boolean;
  }) => ({
    ...site,
    ssl_url: addressOf(site.name),
    url: addressOf(site.name).replace(/^https:/, "http:"),
    published_deploy: current === null ? null : { id: current },
  });
  const deployJson = (d: FakeDeploy) => {
    const site = sites.get(d.site_id);
    return {
      id: d.id,
      site_id: d.site_id,
      state: d.state,
      required: d.required,
      ssl_url: site === undefined ? null : addressOf(site.name),
      deploy_ssl_url: `https://${d.id}--site.netlify.app`,
      created_at: d.created_at,
      published_at: d.published_at,
    };
  };

  /**
   * Forms in the current deploy's HTML with `data-netlify="true"` and a name, whatever the order of
   * their attributes, like Netlify's detection: none on a site with it off.
   */
  function formsOf(siteId: string) {
    const site = sites.get(siteId);
    const deploy = deploys.get(site?.current ?? "");
    if (deploy === undefined || site?.forms !== true) return [];
    const forms: { id: string; name: string; paths: string[] }[] = [];
    for (const [path, digest] of Object.entries(deploy.files)) {
      const html = new TextDecoder().decode(blobs.get(digest));
      for (const [tag] of html.matchAll(/<form\b[^>]*>/g)) {
        const name = / name="([^"]+)"/.exec(tag)?.[1];
        if (name === undefined || !tag.includes(' data-netlify="true"')) continue;
        forms.push({ id: `form-${name}`, name, paths: [path] });
      }
    }
    return forms;
  }

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const path = url.pathname.replace(/^\/api\/v1/, "");
    requests.push({ method, path });
    init?.signal?.throwIfAborted();
    if (unreachable) throw new TypeError("fetch failed");

    const headers = new Headers(init?.headers);
    // Sign-in tickets are requested before there is a token.
    const signedIn = headers.get("Authorization") === `Bearer ${FAKE_TOKEN}`;
    if (!signedIn && !path.startsWith("/oauth/")) return json(401, {});
    const failure = failures.findIndex((f) => f.method === method && f.pattern.test(path));
    if (failure !== -1) {
      const [{ status, headers: extra }] = failures.splice(failure, 1) as [
        (typeof failures)[number],
      ];
      if (status === "network") throw new TypeError("fetch failed");
      return new Response(JSON.stringify({ code: status, message: "injected failure" }), {
        status,
        headers: extra,
      });
    }

    const route = (verb: string, pattern: RegExp) => {
      const match = method === verb ? path.match(pattern) : null;
      return match === null ? null : match.slice(1).map(decodeURIComponent);
    };
    let params: string[] | null = null;

    if (route("POST", /^\/oauth\/tickets$/)) {
      if (url.searchParams.get("client_id") !== FAKE_CLIENT_ID) return json(401, {});
      const ticket = { id: `ticket-${++ids}`, authorized: false, polls: 0 };
      tickets.set(ticket.id, ticket);
      return json(201, { id: ticket.id, authorized: false, client_id: FAKE_CLIENT_ID });
    }
    params = route("GET", /^\/oauth\/tickets\/([^/]+)$/);
    if (params) {
      const ticket = tickets.get(params[0] ?? "");
      if (ticket === undefined) return json(404, {});
      ticket.polls++;
      if (approveAfter !== null && ticket.polls >= approveAfter) ticket.authorized = true;
      return json(200, { id: ticket.id, authorized: ticket.authorized });
    }
    params = route("POST", /^\/oauth\/tickets\/([^/]+)\/exchange$/);
    if (params) {
      const ticket = tickets.get(params[0] ?? "");
      if (ticket?.authorized !== true) return json(401, {});
      tickets.delete(ticket.id);
      return json(201, { id: "token-1", access_token: FAKE_TOKEN, user_id: "user-1" });
    }
    if (route("GET", /^\/user$/)) return json(200, { id: "user-1" });
    if (route("GET", /^\/sites$/)) {
      // A page at a time, the next one's address in `Link`, as Netlify's lists are.
      const size = Math.min(Number(url.searchParams.get("per_page") ?? 100), 100);
      const page = Number(url.searchParams.get("page") ?? 1);
      const all = [...sites.values()];
      const answer = json(200, all.slice((page - 1) * size, page * size).map(siteJson));
      if (all.length > page * size) {
        const next = new URL(url);
        next.searchParams.set("page", String(page + 1));
        answer.headers.set("Link", `<${next.href}>; rel="next"`);
      }
      return answer;
    }
    if (route("POST", /^\/sites$/)) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        name?: string;
        processing_settings?: { ignore_html_forms?: boolean };
      };
      // A UUID, as Netlify's site ids are.
      const id = `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
      const forms = body.processing_settings?.ignore_html_forms === false;
      const site = { id, name: body.name ?? `random-${ids}`, current: null, forms };
      sites.set(site.id, site);
      return json(201, siteJson(site));
    }
    params = route("GET", /^\/sites\/([^/]+)$/);
    if (params) {
      const site = sites.get(params[0] ?? "");
      return site === undefined ? json(404, {}) : json(200, siteJson(site));
    }
    params = route("POST", /^\/sites\/([^/]+)\/deploys$/);
    if (params) {
      const siteId = params[0] ?? "";
      if (!sites.has(siteId)) return json(404, {});
      const body = JSON.parse(String(init?.body)) as { files: Record<string, string> };
      const required = [...new Set(Object.values(body.files))].filter((d) => !blobs.has(d));
      const deploy: FakeDeploy = {
        id: `deploy-${++ids}`,
        site_id: siteId,
        files: body.files,
        required,
        state: required.length > 0 ? "uploading" : "processing",
        created_at: new Date(ids * 1000).toISOString(),
        published_at: null,
      };
      deploys.set(deploy.id, deploy);
      return json(200, deployJson(deploy));
    }
    params = route("POST", /^\/sites\/([^/]+)\/deploys\/([^/]+)\/restore$/);
    if (params) {
      const site = sites.get(params[0] ?? "");
      const deploy = deploys.get(params[1] ?? "");
      if (site === undefined || deploy?.state !== "ready") return json(404, {});
      site.current = deploy.id;
      return json(200, { ...deployJson(deploy), state: "current" });
    }
    params = route("GET", /^\/sites\/([^/]+)\/forms$/);
    if (params) return json(200, formsOf(params[0] ?? ""));
    params = route("GET", /^\/deploys\/([^/]+)$/);
    if (params) {
      const deploy = deploys.get(params[0] ?? "");
      if (deploy === undefined) return json(404, {});
      if (deploy.state === "processing") {
        if (processingPolls > 0) processingPolls--;
        else end(deploy, finalState);
      }
      return json(200, deployJson(deploy));
    }
    params = route("POST", /^\/deploys\/([^/]+)\/cancel$/);
    if (params) {
      const deploy = deploys.get(params[0] ?? "");
      if (deploy === undefined) return json(404, {});
      if (whenCancelled === "too-late") end(deploy, "ready");
      // Not in Netlify's documentation, which says only that a cancel answers 201 (#3144).
      if (deploy.state === "ready") return json(422, { message: "already live" });
      if (whenCancelled === "stops") deploy.state = "error";
      return json(201, deployJson(deploy));
    }
    // The file path keeps its encoding here; it is decoded segment by segment below.
    const upload = method === "PUT" ? path.match(/^\/deploys\/([^/]+)\/files\/(.+)$/) : null;
    if (upload) {
      const deploy = deploys.get(decodeURIComponent(upload[1] ?? ""));
      if (deploy === undefined) return json(404, {});
      const filePath = `/${(upload[2] ?? "").split("/").map(decodeURIComponent).join("/")}`;
      // Bytes or a stream of them, as `fetch` takes either.
      const data = new Uint8Array(await new Response(init?.body).arrayBuffer());
      // Always sent with its length, never in chunks without one (#2850).
      if (headers.get("Content-Length") !== String(data.byteLength)) return json(411, {});
      const digest = sha1(data);
      if (deploy.files[filePath] !== digest) return json(422, { message: "digest mismatch" });
      blobs.set(digest, data);
      deploy.required = deploy.required.filter((d) => d !== digest);
      if (deploy.required.length === 0) deploy.state = "processing";
      return json(200, { id: digest, path: filePath });
    }
    return json(404, {});
  };

  return {
    fetch: fakeFetch,
    requests,
    /** Uploads (PUT) made so far, by site path. */
    uploads: () =>
      requests
        .filter((r) => r.method === "PUT")
        .map((r) => r.path.replace(/^\/deploys\/[^/]+\/files\//, "")),
    /** The live content of `path` on `siteId`. */
    live(siteId: string, path: string): string | undefined {
      const deploy = deploys.get(sites.get(siteId)?.current ?? "");
      const digest = deploy?.files[`/${path}`];
      return digest === undefined ? undefined : new TextDecoder().decode(blobs.get(digest));
    },
    /** Makes the next `times` matching requests fail with `status` (or a network error). */
    failNext(
      method: string,
      pattern: RegExp,
      status: number | "network",
      { times = 1, headers = {} }: { times?: number; headers?: Record<string, string> } = {},
    ) {
      for (let i = 0; i < times; i++) failures.push({ method, pattern, status, headers });
    },
    /** Sign-in tickets are approved on the `polls`-th check, or never (`null`). */
    approveTickets(polls: number | null) {
      approveAfter = polls;
    },
    /** The id of the site named `name`, if there is one. */
    siteNamed: (name: string) => [...sites.values()].find((site) => site.name === name)?.id,
    /** Forgets deploy `id`, as Netlify does once a deploy is older than the account keeps. */
    dropDeploy(id: string) {
      deploys.delete(id);
    },
    /**
     * What a cancel of a deploy under way does: `stops` it, comes `too-late` as it has just gone
     * live, or is `ignored`, the deploy going on as it was.
     */
    cancelling(does: "stops" | "too-late" | "ignored") {
      whenCancelled = does;
    },
    /** Deploys stay "processing" for `polls` polls, then end in `state`. */
    processing(polls: number, state = "ready") {
      processingPolls = polls;
      finalState = state;
    },
    /**
     * Ends every deploy Netlify is still at work on in `state`, with nobody asking (#3178): `served`
     * by its site, when it's ready, unless it says not. With `only`, that deploy alone, whatever it was.
     */
    finishDeploys(
      state = "ready",
      { served = true, only }: { readonly served?: boolean; readonly only?: string } = {},
    ) {
      for (const deploy of deploys.values()) {
        const ends = only === undefined ? deploy.state === "processing" : deploy.id === only;
        if (ends) end(deploy, state, served);
      }
    },
    /** Publishes `siteId` from somewhere else: a newer deploy of its own, live at once. */
    publishElsewhere(siteId: string) {
      const id = `deploy-${++ids}`;
      const at = new Date().toISOString();
      const made = { id, site_id: siteId, files: {}, required: [], created_at: at };
      const deploy: FakeDeploy = { ...made, state: "processing", published_at: null };
      deploys.set(id, deploy);
      end(deploy, "ready");
    },
    /** Whether Netlify can't be reached, until it's said otherwise: every request then fails. */
    unreachable(is: boolean) {
      unreachable = is;
    },
  };
}
