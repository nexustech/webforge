import { createServer, type IncomingMessage } from "node:http";
import type { Page } from "@playwright/test";
import { listenOnUsablePort } from "@webforge/publish/ports";
import { FAKE_CLIENT_ID, FAKE_TOKEN, fakeNetlify } from "@webforge/test-utils/netlify";
import { expect, test as fixture } from "./test.js";

// A mock of Netlify's API on this computer (4.2, #70), for the app to publish to as it would to
// Netlify: the same in-memory service `@webforge/publish`'s tests use, answering HTTP. The app
// reaches it when launched with `WEBFORGE_E2E_NETLIFY_API` set to its `apiBase`, which only an
// unpackaged app honours. It answers sign-in tickets, sites, the digest deploy, file uploads,
// deploy polling, a deploy, its cancel and its restore, and forms; and it serves each site at its own address
// below `/served/`, as Netlify serves it to visitors, or sends them to Netlify's login when the
// test protects it. 4.4b's UI tests can use it too.

/** A form Netlify found in a site's live deploy. */
type MockForm = { readonly name: string; readonly paths: readonly string[] };

/** The mock, running: where it answers, and what was sent to it. */
export type MockNetlify = {
  /** Its API's address, `http://127.0.0.1:<port>/api/v1`: the app's `WEBFORGE_E2E_NETLIFY_API`. */
  readonly apiBase: string;
  /** The only token it accepts, and the client ID its sign-in tickets need. */
  readonly token: string;
  readonly clientId: string;
  /** A new Netlify site, as the person's account would have, finding its forms: its id. */
  addSite(name: string): Promise<string>;
  /** The id of the account's site named `name`, if it has one: one the app made, say (4.4b). */
  siteNamed(name: string): string | undefined;
  /** Sends the site's visitors to Netlify's login, as site protection does. */
  protect(siteId: string): void;
  /** The address the site is served at, as Netlify's record of it gives. */
  addressOf(name: string): string;
  /** The site paths uploaded so far, in order: only what Netlify didn't have. */
  uploads(): readonly string[];
  /** The id of the deploy the site serves. */
  live(siteId: string): Promise<string | undefined>;
  /** The live content of `path` (`index.html`), as a visitor would get it. */
  file(siteId: string, path: string): string | undefined;
  /** The forms Netlify finds in the site's live deploy. */
  forms(siteId: string): Promise<readonly MockForm[]>;
  /** Forgets deploy `id`, as Netlify does once a deploy is older than the account keeps. */
  dropDeploy(id: string): void;
  /**
   * Keeps the next deploy at work once everything is sent, until it's cancelled: which comes just
   * too late, as it has gone live, or stops it (#3144).
   */
  holdDeploy(whenCancelled: "too-late" | "stops"): void;
  /** Ends every deploy still at work, in `state` (`error`, say), or live (#3178). */
  finishDeploys(state?: string): void;
  /** Every request so far: method and path below `/api/v1`. */
  readonly requests: readonly { readonly method: string; readonly path: string }[];
  close(): Promise<void>;
};

/** The whole body of `request`. */
async function bodyOf(request: IncomingMessage): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return new Uint8Array(Buffer.concat(chunks));
}

/** Starts the mock on a free port of 127.0.0.1. */
async function startMockNetlify(): Promise<MockNetlify> {
  let origin = "";
  const served = (name: string) => `${origin}/served/${encodeURIComponent(name)}/`;
  const fake = fakeNetlify({ addressOf: served });
  const protectedSites = new Set<string>();
  const server = createServer((request, response) => {
    void (async () => {
      // A visitor to a site: its home page, or Netlify's login for a protected one.
      const visit = /^\/served\/([^/]+)\//.exec(request.url ?? "");
      if (visit !== null) {
        const siteId = fake.siteNamed(decodeURIComponent(visit[1] ?? ""));
        if (siteId !== undefined && protectedSites.has(siteId)) {
          response.writeHead(302, {
            Location: `https://app.netlify.com/edge-access/${visit[1]}?redirect=%2F`,
          });
          response.end();
          return;
        }
        const page = siteId === undefined ? undefined : fake.live(siteId, "index.html");
        response.writeHead(page === undefined ? 404 : 200, { "Content-Type": "text/html" });
        response.end(page ?? "");
        return;
      }
      const bytes = await bodyOf(request);
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === "string") headers.set(name, value);
      }
      // A file upload is bytes; anything else Netlify is sent is JSON.
      const body =
        bytes.length === 0
          ? undefined
          : request.method === "PUT"
            ? bytes
            : new TextDecoder().decode(bytes);
      const answer = await fake.fetch(`http://127.0.0.1${request.url ?? "/"}`, {
        method: request.method ?? "GET",
        headers,
        ...(body === undefined ? {} : { body }),
      });
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    })().catch(() => {
      response.writeHead(500);
      response.end();
    });
  });
  // A port main's fetch reaches: never one it refuses (#1492).
  const port = await listenOnUsablePort(server, "127.0.0.1");
  origin = `http://127.0.0.1:${port}`;
  const apiBase = `${origin}/api/v1`;

  /** A signed-in request to the fake itself, for what a test looks at. */
  const ask = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const answer = await fake.fetch(`${apiBase}${path}`, {
      method,
      headers: { Authorization: `Bearer ${FAKE_TOKEN}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return (await answer.json()) as T;
  };
  // What the test asks isn't what the app sent.
  const sent = () => fake.requests.length;
  const forget = (from: number) => {
    fake.requests.splice(from);
  };

  return {
    apiBase,
    token: FAKE_TOKEN,
    clientId: FAKE_CLIENT_ID,
    async addSite(name) {
      const from = sent();
      // Finding forms, as the sites Webforge creates do (part 2).
      const site = await ask<{ id: string }>("POST", "/sites", {
        name,
        processing_settings: { ignore_html_forms: false },
      });
      forget(from);
      return site.id;
    },
    siteNamed: (name) => fake.siteNamed(name),
    protect: (siteId) => {
      protectedSites.add(siteId);
    },
    addressOf: served,
    uploads: () => fake.uploads(),
    async live(siteId) {
      const from = sent();
      const site = await ask<{ published_deploy: { id: string } | null }>(
        "GET",
        `/sites/${encodeURIComponent(siteId)}`,
      );
      forget(from);
      return site.published_deploy?.id;
    },
    file: (siteId, path) => fake.live(siteId, path),
    async forms(siteId) {
      const from = sent();
      const list = await ask<{ name: string; paths: string[] }[]>(
        "GET",
        `/sites/${encodeURIComponent(siteId)}/forms`,
      );
      forget(from);
      return list.map(({ name, paths }) => ({ name, paths }));
    },
    dropDeploy: (id) => fake.dropDeploy(id),
    holdDeploy: (whenCancelled) => {
      fake.processing(Number.POSITIVE_INFINITY);
      fake.cancelling(whenCancelled);
    },
    finishDeploys: (state) => fake.finishDeploys(state),
    requests: fake.requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/**
 * Runs `use` with a mock of Netlify's API started, and stops it after: the `netlify` fixture both
 * Netlify specs give their tests, the mock started before the app and stopped once it has closed.
 */
async function withMockNetlify(use: (mock: MockNetlify) => Promise<void>): Promise<void> {
  const mock = await startMockNetlify();
  try {
    await use(mock);
  } finally {
    await mock.close();
  }
}

/**
 * The app specs' fixture (test.ts) for a Netlify spec: each test given the mock of Netlify's API
 * ({@link withMockNetlify}), which the app is pointed at, started before the app and stopped once
 * it has closed. A spec that needs more extends it, its `launch` given this one's.
 */
export const netlifyTest = fixture.extend<{ readonly netlify: MockNetlify }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
  netlify: ({}, use) => withMockNetlify(use),
  launch: async ({ launch, netlify }, use) => {
    await use({ ...launch, env: { ...launch.env, WEBFORGE_E2E_NETLIFY_API: netlify.apiBase } });
  },
});

/** Waits for the app's window, open on a site, to let the person publish. */
export async function publishable(page: Page): Promise<void> {
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }),
  ).toBeEnabled();
}

/** What {@link addNetlify} calls of `window.webforge`. */
type SignInCalls = {
  readonly webforge: {
    readonly project: { getCurrent(): Promise<{ sessionId: string } | null> };
    readonly netlify: {
      signInWithToken(token: string): Promise<{ status: string; handle?: string }>;
      saveDestination(
        sessionId: string,
        draft: { name: string; site: { id: string; name: string } },
        signIn: { handle: string },
      ): Promise<{ status: string; destination?: { id: string } }>;
    };
  };
};

/** Saves the mock's site `siteId` as destination "Netlify", signed in with its token. */
export async function addNetlify(page: Page, mock: MockNetlify, siteId: string) {
  return page.evaluate(
    async ({ token, siteId: id }) => {
      const { project, netlify: calls } = (window as unknown as SignInCalls).webforge;
      const sessionId = (await project.getCurrent())?.sessionId ?? "";
      const signedIn = await calls.signInWithToken(token);
      if (signedIn.handle === undefined) throw new Error(`not signed in: ${signedIn.status}`);
      const saved = await calls.saveDestination(
        sessionId,
        { name: "Netlify", site: { id, name: "rosas-bakery" } },
        { handle: signedIn.handle },
      );
      if (saved.destination === undefined) throw new Error(`not saved: ${saved.status}`);
      return { sessionId, destinationId: saved.destination.id };
    },
    { token: mock.token, siteId },
  );
}
