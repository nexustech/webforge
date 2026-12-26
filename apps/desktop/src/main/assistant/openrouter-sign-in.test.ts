import { request } from "node:http";
import { type AddressInfo, Server } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REFUSED_IN_A_ROW, refuseFirstPorts } from "../refused-port.test-helper.js";
import { challengeFor, createOpenRouterSignIn } from "./openrouter-sign-in.js";

/** A fake OpenRouter: hands out `key` for `code` with the right verifier, keeping what it got. */
function openRouter({ code = "the-code", key = "sk-or-v1-new" } = {}) {
  const exchanges: Record<string, unknown>[] = [];
  let challenge = "";
  const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    exchanges.push(body);
    const ok = body.code === code && challengeFor(body.code_verifier ?? "") === challenge;
    return ok
      ? new Response(JSON.stringify({ key, user_id: "u" }), { status: 200 })
      : new Response(JSON.stringify({ error: "invalid code" }), { status: 403 });
  }) as unknown as typeof fetch;
  const opened: URL[] = [];
  const openExternal = vi.fn(async (url: string) => {
    const parsed = new URL(url);
    challenge = parsed.searchParams.get("code_challenge") ?? "";
    opened.push(parsed);
  });
  return { fetchFn, openExternal, exchanges, opened };
}

const signInWith = (fake: ReturnType<typeof openRouter>, timeoutMs?: number) =>
  createOpenRouterSignIn({
    fetchFn: fake.fetchFn,
    openExternal: fake.openExternal,
    keyLabel: () => "Webforge, 13 Nov 2026",
    donePage: () => ({ title: "Signed in", body: "You can close this tab <now>." }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });

/**
 * A GET to the listener, as the browser makes it: its status and page. It connects to
 * `127.0.0.1` unless `address` says another, such as `::1`, where `localhost` may go.
 */
function get(
  url: string,
  host?: string,
  address = "127.0.0.1",
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = request(
      {
        host: address,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        headers: { host: host ?? target.host },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => {
          body += String(chunk);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** Waits until the browser has been opened, and gives the auth URL it was opened at. */
async function authUrl(fake: ReturnType<typeof openRouter>): Promise<URL> {
  await vi.waitFor(() => expect(fake.opened.length).toBeGreaterThan(0));
  const [url] = fake.opened;
  if (url === undefined) throw new Error("not opened");
  return url;
}

/**
 * Makes the next binds of `::1` fail with `codes`, in turn, as another program holding the port
 * or a computer without IPv6 would; gives the `127.0.0.1` listeners made meanwhile, their ports,
 * and the port the sign-in asked for at each `::1` bind, stubbed or not (#2188). A port browsers
 * refuse is given up before any `::1` bind (`onUsablePort`), so those asks are exact.
 *
 * Once the codes run out, `::1` is bound at a port the system picks (0), not the one the sign-in
 * drew: on a busy machine another program may hold that one at `::1`, and the sign-in would draw
 * again, a listener these tests didn't count on (#2188). These tests send the browser's request
 * to `127.0.0.1`, so nothing here uses the `::1` listener's port. That the sign-in pairs `::1` on
 * the browser's port is checked by "listens at ::1 too, on the port the browser is sent to".
 */
function failIpv6Binds(...codes: string[]): {
  loopback4: Server[];
  ports: number[];
  ipv6Asked: number[];
} {
  const loopback4: Server[] = [];
  const ports: number[] = [];
  const ipv6Asked: number[] = [];
  const realListen = Server.prototype.listen;
  vi.spyOn(Server.prototype, "listen").mockImplementation(function (
    this: Server,
    ...args: unknown[]
  ) {
    if (args[1] === "::1") ipv6Asked.push(Number(args[0]));
    const code = args[1] === "::1" ? codes.shift() : undefined;
    if (code !== undefined) {
      process.nextTick(() => this.emit("error", Object.assign(new Error(code), { code })));
      return this;
    }
    if (args[1] === "::1") args[0] = 0;
    if (args[1] === "127.0.0.1") {
      loopback4.push(this);
      this.once("listening", () => ports.push((this.address() as AddressInfo).port));
    }
    return Reflect.apply(realListen, this, args) as Server;
  });
  return { loopback4, ports, ipv6Asked };
}

describe("OpenRouter's sign-in (6.9a, ADR 0026 §3)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens OpenRouter with an S256 challenge, takes the callback, and exchanges the code", async () => {
    const fake = openRouter();
    const signIn = signInWith(fake);
    const signedIn = signIn.start("browser");

    const url = await authUrl(fake);
    expect(url.origin + url.pathname).toBe("https://openrouter.ai/auth");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("key_label")).toBe("Webforge, 13 Nov 2026");
    const callback = new URL(url.searchParams.get("callback_url") ?? "");
    expect(callback.hostname).toBe("localhost");
    expect(callback.pathname).toBe("/callback");
    const state = url.searchParams.get("state") ?? "";
    expect(state.length).toBeGreaterThanOrEqual(20);

    const page = await get(`${callback}?code=the-code&state=${state}`);
    expect(page.status).toBe(200);
    // The page escapes its words, and loads nothing.
    expect(page.body).toContain("You can close this tab &lt;now&gt;.");
    expect(await signedIn).toEqual({ status: "signed-in", key: "sk-or-v1-new" });
    // The verifier went only to OpenRouter's exchange, never into the browser's URL.
    const [exchanged] = fake.exchanges;
    expect(exchanged).toMatchObject({ code: "the-code", code_challenge_method: "S256" });
    expect(url.toString()).not.toContain(String(exchanged?.code_verifier));
    // The listener is gone.
    await expect(get(`${callback}?code=the-code&state=${state}`)).rejects.toThrow();
  });

  it("refuses a callback with the wrong state, Host or path, and waits on for the right one", async () => {
    const fake = openRouter();
    const signIn = signInWith(fake);
    const signedIn = signIn.start("browser");
    const url = await authUrl(fake);
    const callback = new URL(url.searchParams.get("callback_url") ?? "");
    const state = url.searchParams.get("state") ?? "";

    expect((await get(`${callback}?code=the-code&state=guessed`)).status).toBe(400);
    expect(
      (await get(`${callback}?code=the-code&state=${state}`, `evil.example:${callback.port}`))
        .status,
    ).toBe(400);
    expect((await get(`${callback.origin}/other?code=the-code&state=${state}`)).status).toBe(400);
    expect((await get(`${callback}?state=${state}`)).status).toBe(400);
    expect(fake.exchanges).toEqual([]);

    expect((await get(`${callback}?code=the-code&state=${state}`)).status).toBe(200);
    expect(await signedIn).toMatchObject({ status: "signed-in" });
  });

  // It needs an IPv6 loopback, which CI's three systems and the development machines have.
  it("listens at ::1 too, on the port the browser is sent to", async () => {
    const fake = openRouter();
    const signedIn = signInWith(fake).start("browser");
    const url = await authUrl(fake);
    const callback = new URL(url.searchParams.get("callback_url") ?? "");
    // As a browser whose `localhost` goes to `::1` first calls back.
    const page = await get(
      `${callback}?code=the-code&state=${url.searchParams.get("state")}`,
      `localhost:${callback.port}`,
      "::1",
    );
    expect(page.status).toBe(200);
    expect(await signedIn).toEqual({ status: "signed-in", key: "sk-or-v1-new" });
  });

  it("draws another port when another program holds the first at ::1, where localhost may go", async () => {
    const { loopback4, ports, ipv6Asked } = failIpv6Binds("EADDRINUSE", "EADDRINUSE");
    const fake = openRouter();
    const signedIn = signInWith(fake).start("browser");
    const url = await authUrl(fake);
    // Two ports given up, closed at 127.0.0.1 too; the browser was sent to the last drawn. A port
    // browsers refuse may be drawn and given up as well (#1492), so there can be more (#2188).
    expect(loopback4.length).toBeGreaterThanOrEqual(3);
    expect(loopback4.slice(0, -1).filter((server) => server.listening)).toEqual([]);
    expect(loopback4.at(-1)?.listening).toBe(true);
    const callback = new URL(url.searchParams.get("callback_url") ?? "");
    expect(Number(callback.port)).toBe(ports.at(-1));
    // Three tries at ::1, the last paired on the port the browser is sent to.
    expect(ipv6Asked).toHaveLength(3);
    expect(ipv6Asked.at(-1)).toBe(Number(callback.port));
    const page = await get(`${callback}?code=the-code&state=${url.searchParams.get("state")}`);
    expect(page.status).toBe(200);
    expect(await signedIn).toEqual({ status: "signed-in", key: "sk-or-v1-new" });
  });

  it("never sends the browser to a port it refuses, though the system gives five in a row (#1492, #2931)", async () => {
    refuseFirstPorts();
    const fake = openRouter();
    const signedIn = signInWith(fake).start("browser");
    const callback = new URL((await authUrl(fake)).searchParams.get("callback_url") ?? "");
    expect(REFUSED_IN_A_ROW).not.toContain(Number(callback.port));
    vi.restoreAllMocks();
    const state = (await authUrl(fake)).searchParams.get("state");
    expect((await get(`${callback}?code=the-code&state=${state}`)).status).toBe(200);
    expect(await signedIn).toEqual({ status: "signed-in", key: "sk-or-v1-new" });
  });

  it("carries on at 127.0.0.1 alone on a computer without IPv6", async () => {
    const { loopback4, ports, ipv6Asked } = failIpv6Binds("EADDRNOTAVAIL");
    const fake = openRouter();
    const signedIn = signInWith(fake).start("browser");
    const url = await authUrl(fake);
    // One listener, on the port the browser is sent to; any before it were ports browsers refuse,
    // given up (#1492, #2188).
    expect(loopback4.slice(0, -1).filter((server) => server.listening)).toEqual([]);
    expect(loopback4.at(-1)?.listening).toBe(true);
    const callback = new URL(url.searchParams.get("callback_url") ?? "");
    expect(Number(callback.port)).toBe(ports.at(-1));
    // Alone: one try at ::1, on that port, and no other drawn for it.
    expect(ipv6Asked).toEqual([Number(callback.port)]);
    const page = await get(`${callback}?code=the-code&state=${url.searchParams.get("state")}`);
    expect(page.status).toBe(200);
    expect(await signedIn).toEqual({ status: "signed-in", key: "sk-or-v1-new" });
  });

  it("ends as failed when ::1 stays taken", async () => {
    const { ipv6Asked } = failIpv6Binds(
      "EADDRINUSE",
      "EADDRINUSE",
      "EADDRINUSE",
      "EADDRINUSE",
      "EADDRINUSE",
    );
    const fake = openRouter();
    expect(await signInWith(fake).start("browser")).toEqual({ status: "failed" });
    expect(fake.opened).toHaveLength(0);
    expect(ipv6Asked).toHaveLength(5);
  });

  // Its own test: `failIpv6Binds` spies on `listen`, so a second call in one test would spy on
  // its own spy and recurse (#2188).
  it("ends as failed when ::1 won't bind for another reason", async () => {
    const { ipv6Asked } = failIpv6Binds("EACCES");
    const fake = openRouter();
    expect(await signInWith(fake).start("browser")).toEqual({ status: "failed" });
    expect(fake.opened).toHaveLength(0);
    expect(ipv6Asked).toHaveLength(1);
  });

  it("signs in with a pasted code where the browser can't call back, and takes a retry", async () => {
    const fake = openRouter();
    const signIn = signInWith(fake);
    const signedIn = signIn.start("code");
    const url = await authUrl(fake);
    expect(url.searchParams.has("callback_url")).toBe(false);
    expect(url.searchParams.get("code_challenge")).not.toBeNull();

    // A wrong code leaves it waiting.
    expect(await signIn.finishWithCode("typo")).toEqual({ status: "refused" });
    expect(await signIn.finishWithCode(" the-code ")).toEqual({
      status: "signed-in",
      key: "sk-or-v1-new",
    });
    expect(await signedIn).toMatchObject({ status: "signed-in" });
    expect(await signIn.finishWithCode("the-code")).toEqual({ status: "cancelled" });
  });

  it("hands on no key from a pasted code when the sign-in is cancelled during the exchange", async () => {
    const fake = openRouter();
    const signIn = signInWith(fake);
    const ended = signIn.start("code");
    await authUrl(fake);
    const finishing = signIn.finishWithCode("the-code");
    signIn.cancel();
    expect(await finishing).toEqual({ status: "cancelled" });
    expect(await ended).toEqual({ status: "cancelled" });
    expect(fake.exchanges).toHaveLength(1);
  });

  it("ends as cancelled, timed out, offline, or failed when no browser opens", async () => {
    const cancelling = signInWith(openRouter());
    const cancelled = cancelling.start("browser");
    cancelling.cancel();
    expect(await cancelled).toEqual({ status: "cancelled" });

    // A second sign-in cancels the first.
    const twice = signInWith(openRouter());
    const first = twice.start("code");
    void twice.start("code");
    expect(await first).toEqual({ status: "cancelled" });
    twice.cancel();

    expect(await signInWith(openRouter(), 20).start("browser")).toEqual({ status: "timed-out" });

    const offline = openRouter();
    offline.fetchFn = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const offlineSignIn = signInWith(offline);
    void offlineSignIn.start("code");
    await authUrl(offline);
    expect(await offlineSignIn.finishWithCode("the-code")).toEqual({ status: "offline" });
    offlineSignIn.cancel();

    const noBrowser = openRouter();
    noBrowser.openExternal.mockRejectedValue(new Error("no handler"));
    expect(await signInWith(noBrowser).start("code")).toEqual({ status: "failed" });
  });
});
